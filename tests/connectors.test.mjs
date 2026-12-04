import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createConnectors } from '../desktop/connectors.mjs'
import { archiveHtml, archiveRp } from '../desktop/axure.mjs'
import { readAxureSitemap } from '../desktop/axure-sitemap.mjs'
import { figmaTarget, transport } from '../desktop/connector-http.mjs'
import { importDocument, importRows, taskIdentity } from '../src/domain/connections.ts'
import { createSpace } from '../src/domain/engine.ts'
import { openStore } from '../desktop/store.mjs'

async function temp(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pmflow-connectors-'))
  assert.equal(path.dirname(path.resolve(dir)), path.resolve(tmpdir()))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' }, status })
async function fixture(t, handle) {
  const dir = await temp(t),
    records = new Map(),
    calls = []
  const vault = {
    read: async (key) => records.get(key) || '',
    save: async (key, v) => records.set(key, v),
  }
  const api = createConnectors({
    vault,
    files: dir,
    jobs: dir,
    fetcher: async (url, opts) => {
      const call = {
        url: new URL(url),
        method: opts.method || 'GET',
        headers: opts.headers || {},
        body: opts.body ? JSON.parse(opts.body) : null,
      }
      calls.push(call)
      if (call.url.pathname.endsWith('/tenant_access_token/internal'))
        return json({ code: 0, tenant_access_token: 'tenant-test', expire: 7200 })
      if (call.url.pathname.endsWith('/authen/plugin_token'))
        return json({ error: { code: 0 }, data: { token: 'plugin-test', expire_time: 7200 } })
      return handle(call)
    },
  })
  return { api, calls, dir }
}
test('Figma reads a linked frame, keeps its comments and image offline, respects project credentials', async (t) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/GucAAAAASUVORK5CYII=',
    'base64',
  )
  const { api, dir, calls } = await fixture(t, ({ url, headers }) => {
    if (url.hostname === 's3-alpha-sig.figma.com') {
      assert.equal(headers['X-Figma-Token'], undefined)
      return new Response(png)
    }
    assert.equal(headers['X-Figma-Token'], 'test-figma')
    if (url.pathname.endsWith('/meta')) return json({ file: { name: '设计系统', version: 'v1' } })
    if (url.pathname.endsWith('/comments'))
      return json({ comments: [{ id: 'c', message: '请评审', user: { handle: '设计师' } }] })
    if (url.pathname.startsWith('/v1/images/'))
      return json({ images: { '1:2': 'https://s3-alpha-sig.figma.com/asset.png' } })
    return json({
      name: '设计系统',
      version: 'v1',
      document: {
        children: [{ name: '首页', children: [{ id: '1:2', name: '画板', type: 'FRAME' }] }],
      },
    })
  })
  await api.connectorSave('space1', 'figma', { secret: 'test-figma' })
  assert.deepEqual(await api.connectorStatus('space1'), { figma: {} })
  await assert.rejects(api.connectorFigma('space2', 'https://figma.com/design/abc'), /配置/)
  const link = 'https://www.figma.com/design/abc/example?node-id=1-2'
  const snapshot = await api.connectorFigma('space1', link)
  assert.equal(snapshot.selected, '1:2')
  assert.equal(snapshot.comments[0].text, '请评审')
  assert.deepEqual(await readFile(path.join(dir, snapshot.image + '.png')), png)
  await api.connectorFigma('space1', link, '1:2', snapshot)
  assert.equal(calls.filter((c) => c.url.pathname === '/v1/files/abc').length, 1)
  assert.equal(calls.filter((c) => c.url.pathname.endsWith('/comments')).length, 2)
  assert.equal(calls.filter((c) => c.url.pathname.startsWith('/v1/images/')).length, 1)
  assert.throws(() => figmaTarget('https://figma.com.example.org/design/abc'))
  await api.connectorSave('space1', 'figma', null)
  assert.deepEqual(await api.connectorStatus('space1'), {})
})
test('platform rate limits respect Retry-After without blocking a different account', async () => {
  let attempts = 0
  const request = transport(async (_url, options) => {
    attempts++
    if (options.headers.Authorization === 'first') {
      return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
    }
    return json({ ok: true })
  })
  const url = 'https://example.com/resource'
  await assert.rejects(request(url, { Authorization: 'first' }), { httpStatus: 429 })
  await assert.rejects(request(url, { Authorization: 'first' }), { httpStatus: 429 })
  assert.deepEqual(await request(url, { Authorization: 'second' }), { ok: true })
  assert.equal(attempts, 2)
})
test('Feishu reads wiki docs and resumes partial publications without duplicate documents or blocks', async (t) => {
  let attempts = 0,
    creates = 0
  const posts = []
  const { api } = await fixture(t, ({ url, body, headers }) => {
    assert.equal(headers.Authorization, 'Bearer tenant-test')
    if (url.pathname.endsWith('/get_node'))
      return json({ code: 0, data: { node: { obj_type: 'docx', obj_token: 'docA' } } })
    if (url.pathname.endsWith('/docA/raw_content')) return json({ data: { content: '正式正文' } })
    if (url.pathname.endsWith('/docA'))
      return json({ data: { document: { title: '远端', revision_id: 6 } } })
    if (url.pathname.endsWith('/documents')) {
      creates++
      return json({ data: { document: { document_id: 'newDoc' } } })
    }
    if (url.pathname.endsWith('/batch_query'))
      return json({ data: { metas: [{ url: 'https://example.feishu.cn/docx/newDoc' }] } })
    if (url.pathname.endsWith('/children')) {
      posts.push({
        text: body.children[0],
        token: url.searchParams.get('client_token'),
        n: body.children.length,
      })
      if (++attempts === 2) return json({ code: 999, msg: '模拟暂时失败' }, 503)
      return json({ data: {} })
    }
    throw new Error('Unknown API ' + url.pathname)
  })
  await api.connectorSave('space1', 'feishu', { appId: 'app', secret: 'secret' })
  const doc = await api.connectorDocument('space1', 'https://example.feishu.cn/wiki/wikiA')
  assert.deepEqual(doc, { title: '远端', key: 'docA', text: '正式正文', revision: 6 })
  const req = {
    title: '发布',
    artifact: 'art-1',
    folder: 'folder',
    lines: Array.from({ length: 52 }, (_, i) => ({
      kind: i ? 'text' : 'heading1',
      text: '段落' + i,
    })),
  }
  await assert.rejects(api.connectorPublish('space1', req), /模拟暂时失败/)
  const [a, b] = await Promise.all([
    api.connectorPublish('space1', req),
    api.connectorPublish('space1', req),
  ])
  assert.deepEqual(a, b)
  assert.equal(a.link, 'https://example.feishu.cn/docx/newDoc')
  assert.equal(creates, 1)
  assert.deepEqual(
    posts.map((p) => p.n),
    [50, 2, 2],
  )
  assert.equal(posts[1].token, posts[2].token)
  assert.equal(posts[0].text.heading1.elements[0].text_run.content, '段落0')
  await api.connectorPublish('space1', req)
  assert.equal(posts.length, 3)
})
test('Bitable records paginate and compare remote state before writing; repeat writes are idempotent', async (t) => {
  let state = '进行中',
    writes = 0
  const { api } = await fixture(t, ({ url, method, body }) => {
    if (url.pathname.endsWith('/search'))
      return json({
        data: {
          items: [
            { record_id: 'rec1', fields: { 标题: [{ text: '上线' }], 状态: state } },
            { record_id: 'rec2', fields: {} },
          ],
          has_more: true,
          page_token: 'next',
        },
      })
    if (url.pathname.endsWith('/fields'))
      return json({
        data: {
          items: [
            {
              field_name: '状态',
              type: 3,
              property: { options: ['进行中', '已完成', '受阻'].map((name) => ({ name })) },
            },
          ],
        },
      })
    if (method === 'PUT') {
      writes++
      state = body.fields.状态
      return json({ data: {} })
    }
    return json({
      data: { record: { record_id: 'rec1', fields: { 标题: [{ text: '上线' }], 状态: state } } },
    })
  })
  await api.connectorSave('s', 'feishu', { appId: 'app', secret: 'secret' })
  const form = {
    link: 'https://corp.feishu.cn/base/base1?table=tbl1',
    titleField: '标题',
    statusField: '状态',
  }
  const page = await api.connectorTable('s', form)
  assert.equal(page.cursor, 'next')
  assert.equal(page.rows[0].title, '上线')
  assert.equal(page.rows[1].title, 'rec2')
  assert.equal(page.rows[1].state, '')
  const ref = { ...form, link: page.rows[0].link, provider: 'bitable' }
  assert.equal((await api.connectorTask('s', ref)).state, '进行中')
  state = '受阻'
  await assert.rejects(api.connectorTask('s', ref, '进行中', '已完成'), /远端状态已变/)
  assert.equal(writes, 0)
  await api.connectorTask('s', ref, '受阻', '已完成')
  await api.connectorTask('s', ref, '受阻', '已完成')
  assert.equal(writes, 1)
})
test('Feishu Project and Jira use workflow transition IDs and site-bound credentials', async (t) => {
  let current = 'a',
    transitions = 0
  const { api } = await fixture(t, ({ url, headers, method, body }) => {
    if (url.hostname === 'project.feishu.cn') {
      assert.equal(headers['X-PLUGIN-TOKEN'], 'plugin-test')
      assert.equal(headers['X-USER-KEY'], 'owner')
      if (url.pathname.endsWith('state_change')) {
        assert.equal(body.transition_id, 47)
        current = 'b'
        transitions++
        return json({ err_code: 0 })
      }
      if (url.pathname.endsWith('/workflow/query')) {
        assert.equal(method, 'POST')
        return json({
          data: {
            state_flow_nodes: [
              { id: 'a', name: '进行中' },
              { id: 'b', name: '已完成' },
            ],
            connections: [{ source_state_key: 'a', target_state_key: 'b', transition_id: 47 }],
          },
        })
      }
      assert.deepEqual(body.work_item_ids, [123])
      return json({ data: [{ name: '需求', work_item_status: { state_key: current } }] })
    }
    assert.equal(url.hostname, 'team.atlassian.net')
    assert.ok(headers.Authorization.startsWith('Basic '))
    if (url.pathname.endsWith('/transitions')) {
      if (method === 'POST') {
        assert.equal(body.transition.id, '19')
        current = '2'
        transitions++
        return new Response(null, { status: 204 })
      }
      return json({ transitions: [{ id: '19', to: { id: '2', name: 'Done' } }] })
    }
    return json({
      fields: {
        summary: 'Ticket',
        status: {
          id: current,
          name: current === '2' ? 'Done' : 'To Do',
          statusCategory: { key: 'new' },
        },
      },
    })
  })
  await api.connectorSave('s', 'project', { appId: 'plugin', userKey: 'owner', secret: 'secret' })
  assert.equal(
    (
      await api.connectorTask(
        's',
        { provider: 'project', link: 'https://project.feishu.cn/team/story/detail/123' },
        'a',
        'b',
      )
    ).state,
    'b',
  )
  current = '1'
  await api.connectorSave('s', 'jira', {
    site: 'https://team.atlassian.net',
    email: 'qa@example.org',
    secret: 'secret',
  })
  await assert.rejects(
    api.connectorTask('s', { provider: 'jira', link: 'https://other.atlassian.net/browse/PM-1' }),
    /已配置/,
  )
  assert.equal(
    (
      await api.connectorTask(
        's',
        { provider: 'jira', link: 'https://team.atlassian.net/browse/PM-1' },
        '1',
        '2',
      )
    ).state,
    '2',
  )
  assert.equal(transitions, 2)
})
test('importing the same sources or tasks keeps their local IDs and bindings across a database reload', async (t) => {
  let db
  t.after(() => db?.close())
  const dir = await temp(t),
    file = path.join(dir, 'qa.sqlite')
  db = openStore(file)
  const s = createSpace('QA')
  const doc = { title: '周报', text: '第一个版本', revision: 1, key: 'doc1' },
    url = 'https://a.feishu.cn/docx/doc1'
  const source = importDocument(s, doc, url)
  s.sources[0].state = '已归档'
  assert.equal(importDocument(s, { ...doc, text: '新正文', revision: 2 }, url), source)
  assert.equal(importDocument(s, { ...doc, text: '新正文', revision: 2 }, url), source)
  assert.throws(() => importDocument(s, doc, url), /重新读取/)
  const form = {
    link: 'https://a.feishu.cn/base/base?table=tbl',
    titleField: '标题',
    statusField: '状态',
  }
  const row = { link: form.link + '&record=rec', id: 'rec', title: '工作', state: 'Open' }
  importRows(s, form, [row], { Open: '待开始' })
  const task = s.tasks[0].id
  importRows(s, form, [{ ...row, state: 'Done' }], { Done: '已完成' })
  db.save(0, { format: 1, activeId: s.id, spaces: [s], settings: {} })
  db.close()
  db = openStore(file)
  const saved = db.load().data.spaces[0]
  assert.equal(saved.sources.length, 1)
  assert.equal(saved.sources[0].state, '已归档')
  assert.deepEqual(saved.sources[0].feishu.history, [
    { revision: 1, title: doc.title, body: doc.text },
  ])
  assert.equal(saved.tasks.length, 1)
  assert.equal(saved.tasks[0].id, task)
  assert.equal(saved.tasks[0].external.baseline, 'Done')
  assert.equal(saved.tasks[0].state, '已完成')
  assert.equal(
    taskIdentity({ provider: 'jira', link: 'https://a.atlassian.net/browse/EX-1' }),
    taskIdentity({ provider: 'jira', link: 'https://a.atlassian.net/board?selectedIssue=EX-1' }),
  )
})
test('Axure archives RP originals and copies the resources needed to run an HTML export', async (t) => {
  const dir = await temp(t),
    storage = path.join(dir, 'store'),
    html = path.join(dir, 'export')
  await mkdir(storage)
  await mkdir(html)
  await mkdir(path.join(html, 'resources'))
  await writeFile(path.join(html, 'index.html'), '<button>预览</button>')
  await writeFile(path.join(html, 'resources', 'click.js'), 'document.title="ready"')
  const local = await archiveHtml(storage, html)
  assert.equal(local.entry, 'index.html')
  assert.match(
    await readFile(path.join(storage, local.key, 'resources', 'click.js'), 'utf8'),
    /ready/,
  )
  await writeFile(path.join(dir, '原型.rp'), 'sample RP archive')
  const file = await archiveRp(storage, path.join(dir, '原型.rp'))
  assert.equal(
    await readFile(path.join(storage, 'sources', file.key, 'original.rp'), 'utf8'),
    'sample RP archive',
  )
  assert.equal((await archiveRp(storage, path.join(dir, '原型.rp'))).key, file.key)
  await assert.rejects(archiveHtml(storage, path.join(html, 'resources')), /index.html/)
})
test('Axure RP reads the local sitemap through the negotiated session, including streamed replies', async () => {
  const result = await readAxureSitemap(async (_url, options) => {
    if (options.method === 'DELETE') return new Response(null, { status: 204 })
    const rpc = JSON.parse(options.body)
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (rpc.method === 'initialize')
      return new Response(
        JSON.stringify({
          id: rpc.id,
          result: { serverInfo: { name: 'Axure RP' }, protocolVersion: '2025-03-26' },
        }),
        { headers: { 'Mcp-Session-Id': 'qa' } },
      )
    assert.equal(options.headers['Mcp-Session-Id'], 'qa')
    if (rpc.method === 'tools/list')
      return json({
        id: rpc.id,
        result: { tools: [{ name: 'get_sitemap', inputSchema: { type: 'object' } }] },
      })
    assert.equal(rpc.params.name, 'get_sitemap')
    return new Response(
      'event: message\r\ndata: ' +
        JSON.stringify({
          id: rpc.id,
          result: { content: [{ type: 'text', text: '首页 → 详情' }] },
        }) +
        '\r\n\r\n',
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  }, 'http://127.0.0.1:41414/mcp')
  assert.equal(result.text, '首页 → 详情')
})

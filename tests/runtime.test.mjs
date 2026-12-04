import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { initialWorkspace } from '../src/domain/seed.ts'
import { prepareChat } from '../src/domain/chat.ts'
import { createFlowRuntime } from '../desktop/flow-runtime.mjs'
import { readSections } from '../desktop/flow-content.mjs'
import { createFigmaBridge } from '../desktop/figma-bridge.mjs'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import {
  dependencies,
  isWorkflowInstruction,
  suggestCapabilities,
} from '../shared/flow-catalog.mjs'
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
async function fixture(t, custom = {}) {
  const data = initialWorkspace(),
    space = data.spaces[0],
    req = space.requirements.find((r) => r.code === 'REQ-024')
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pmflow-runtime-'))
  let rt
  const options = {
    dbFile: path.join(dir, 'flows.sqlite'),
    folder: path.join(dir, 'files'),
    workspace: () => data,
    invokeModel: () => assert.fail('unexpected model call'),
    cancelModel: () => {},
    connectors: {},
    ...custom,
  }
  const reopen = () => {
    rt?.close()
    rt = createFlowRuntime(options)
  }
  reopen()
  t.after(async () => {
    rt.close()
    await rm(dir, { recursive: true, force: true })
  })
  const request = (id, ids, extra = {}) => ({
    id,
    spaceId: space.id,
    reqId: req.id,
    instruction: '根据会议生成评审材料',
    steps: ids.map((id) => ({ id, runner: 'local' })),
    ...extra,
  })
  async function until(id, state) {
    const end = Date.now() + 8000
    while (Date.now() < end) {
      const j = rt.list(space.id).find((j) => j.id === id)
      if (j?.state === state) return j
      await wait(15)
    }
    assert.fail(JSON.stringify(rt.list(space.id).find((j) => j.id === id)))
  }
  return {
    get rt() {
      return rt
    },
    data,
    space,
    req,
    dir,
    request,
    reopen,
    until,
  }
}
test('the planner maps deliverables to a dependency graph and keeps ordinary questions conversational', () => {
  assert.deepEqual(
    suggestCapabilities('完善 PRD，设计业务流程图，生成高保真交互原型，并制作内部评审 PPT'),
    ['prd', 'flow', 'prototype', 'slides'],
  )
  assert.deepEqual(dependencies('slides', ['prd', 'flow', 'slides']), ['prd', 'flow'])
  assert.ok(isWorkflowInstruction('根据会议生成交互原型和 PPT'))
  assert.equal(isWorkflowInstruction('怎么生成一个 PPT？'), false)
  const screen = {
    title: '核对',
    lines: [],
    controls: [{ label: '范围', type: 'select', options: ['本部门', '本项目'] }],
  }
  assert.deepEqual(readSections(JSON.stringify({ sections: [screen] }), 'prototype'), [screen])
  assert.throws(
    () =>
      readSections(
        JSON.stringify({
          sections: [{ ...screen, controls: [{ label: '无效', type: 'script' }] }],
        }),
        'prototype',
      ),
    /控件/,
  )
})
test('native artifacts are valid, linked, versioned, searchable and reusable across restarts', async (t) => {
  const f = await fixture(t)
  const ids = [
    'prd',
    'flow',
    'prototype',
    'mindmap',
    'dictionary',
    'acceptance',
    'review',
    'slides',
  ]
  const req = f.request('job-documents', ids, { sourceId: f.space.sources[0].id })
  await f.rt.create(req)
  const result = await f.until(req.id, 'done')
  assert.equal(result.steps.length, 8)
  const chat = prepareChat(f.space, { page: 'assets' }, '刚才生成了哪些工作流成果？', [], [result])
  assert.ok(chat.messages.at(-1).content.includes(result.steps[0].asset.name))
  assert.ok(result.steps.every((s) => chat.localReply.includes(s.asset.name)))
  assert.ok(chat.messages.at(-1).content.includes(result.steps.at(-1).asset.name))
  assert.ok(chat.refs.some((r) => r.id === req.id + '/prd'))
  assert.ok(
    !prepareChat(
      f.data.spaces[1],
      { page: 'assets' },
      '有哪些工作流成果？',
      [],
      [result],
    ).localReply.includes(result.steps[0].asset.name),
  )
  assert.equal(result.source, f.space.sources[0].title)
  assert.ok(result.steps.every((s) => s.asset.version === 1 && s.asset.hash.length === 64))
  const files = {}
  for (const step of result.steps) {
    const { bytes } = await f.rt.file(f.space.id, req.id, step.id)
    files[step.id] = bytes
  }
  assert.ok(strFromU8(unzipSync(files.prd)['word/document.xml']).includes(f.req.title))
  assert.ok(strFromU8(unzipSync(files.dictionary)['xl/worksheets/sheet1.xml']).includes('字段'))
  assert.ok(Object.keys(unzipSync(files.slides)).includes('ppt/slides/slide2.xml'))
  assert.ok(
    JSON.parse(strFromU8(unzipSync(files.mindmap)['content.json']))[0].rootTopic.children.attached
      .length,
  )
  assert.ok(files.prototype.toString().includes('type="radio"'))
  assert.ok(files.prototype.toString().includes('type="month"'))
  assert.match(files.flow.toString(), /^flowchart TD/)
  assert.ok(f.rt.search(f.space.id, '产品需求文档').some((s) => s.id === 'job-documents/prd'))
  await f.rt.create(req)
  assert.equal(f.rt.list(f.space.id).length, 1)
  await assert.rejects(f.rt.file(f.data.spaces[1].id, req.id, 'prd'), /当前项目/)
  f.rt.review(f.space.id, req.id, 'slides', '已通过')
  f.reopen()
  assert.equal(f.rt.list(f.space.id)[0].steps.at(-1).asset.review, '已通过')
  await f.rt.create(f.request('job-reuse', ['slides'], { prior: { job: req.id, kind: 'review' } }))
  const next = await f.until('job-reuse', 'done')
  assert.equal(next.steps[0].asset.version, 2)
  assert.equal(next.prior, result.steps.find((s) => s.id === 'review').asset.name)
  f.req.goal += '目标更新'
  assert.ok(f.rt.list(f.space.id).every((j) => j.outdated))
  await writeFile(path.join(f.dir, 'files', result.steps[0].asset.hash + '.docx'), 'damaged')
  await assert.rejects(f.rt.file(f.space.id, req.id, 'prd'), /校验失败/)
})
test('multiple model runners consume real dependency outputs; malformed results are retried without duplicating completed steps', async (t) => {
  const calls = []
  let fail = true
  const f = await fixture(t, {
    invokeModel: async (r) => {
      calls.push(r)
      return {
        text:
          r.runner === 'deepseek' && fail
            ? 'invalid'
            : JSON.stringify({ sections: [{ title: '独立模型章节', lines: ['联调确认结果'] }] }),
        usage: { total: 16 },
        model: r.model,
      }
    },
  })
  await f.rt.create(
    f.request('job-models', [], {
      steps: [
        { id: 'prd', runner: 'codex' },
        { id: 'review', runner: 'deepseek' },
      ],
    }),
  )
  const failed = await f.until('job-models', 'failed')
  assert.equal(failed.steps[0].state, 'done')
  assert.ok(failed.steps[1].error.includes('章节'))
  assert.ok(calls[1].prompt.includes('联调确认结果'))
  fail = false
  f.rt.control(f.space.id, 'job-models', 'resume')
  const passed = await f.until('job-models', 'done')
  assert.deepEqual(
    calls.map((c) => c.runner),
    ['codex', 'deepseek', 'deepseek'],
  )
  assert.equal(passed.steps[1].report.usage.total, 16)
  assert.deepEqual(
    f.rt.usage(f.space.id).map((c) => c.status),
    ['完成', '失败', '完成'],
  )
})

test('the Figma development plugin builds editable frames and the loopback bridge accepts its receipt once', async (t) => {
  const bridge = createFigmaBridge(0)
  t.after(() => bridge.close())
  const plan = {
    format: 'pmflow-design-v1',
    assetId: 'flow-fixture/design',
    project: '测试项目',
    title: '对账页',
    sections: [{ title: '核对', lines: ['检查月份'] }],
  }
  let receipt
  const code = await bridge.pair('job', plan, (r) => (receipt = r))
  const post = (route, data, origin = 'null') =>
    fetch(bridge.endpoint + '/' + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: origin },
      body: JSON.stringify(data),
    })
  assert.equal((await post('design', { code }, 'https://unrelated.example')).status, 403)
  const payload = await (await post('design', { code })).json()
  assert.deepEqual(payload, plan)
  const page = { children: [] },
    results = []
  let n = 0
  function makeNode(type) {
    const data = new Map()
    const node = {
      type,
      id: '7:' + ++n,
      children: [],
      parent: page,
      resize() {},
      getPluginData: (k) => data.get(k) || '',
      setPluginData: (k, v) => data.set(k, v),
      appendChild(c) {
        c.parent.children = c.parent.children.filter((i) => i !== c)
        c.parent = this
        this.children.push(c)
      },
    }
    page.children.push(node)
    return node
  }
  const figma = {
    currentPage: page,
    root: { name: '测试 Figma 文件' },
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView() {} },
    ui: { postMessage: (m) => results.push(m) },
    loadFontAsync: async () => {},
    createFrame: () => makeNode('FRAME'),
    createText: () => makeNode('TEXT'),
    showUI() {},
  }
  Object.defineProperty(figma, 'fileKey', {
    get() {
      throw Error('private plugin API')
    },
  })
  runInNewContext(
    await readFile(new URL('../desktop/figma-plugin/code.js', import.meta.url), 'utf8'),
    { figma, __html__: '' },
  )
  await figma.ui.onmessage({ type: 'apply', design: payload })
  await figma.ui.onmessage({ type: 'apply', design: payload })
  assert.equal(page.children.length, 1)
  assert.equal(page.children[0].children[0].children.at(-1).characters, '检查月份')
  assert.equal(results[0].type, 'receipt')
  assert.equal(results[0].nodeId, results[1].nodeId)
  assert.ok((await post('receipt', { ...results[0], code })).ok)
  assert.equal(receipt.nodeId, page.children[0].id)
  assert.equal((await post('receipt', { ...results[0], code })).status, 400)
  let valid = true
  const next = await bridge.pair(
    'next',
    plan,
    () => {},
    () => valid,
  )
  valid = false
  assert.equal((await post('design', { code: next })).status, 400)
})
test('pause, restart and cancellation do not commit a late model result', async (t) => {
  let finish
  const canceled = []
  const f = await fixture(t, {
    invokeModel: () =>
      new Promise((ok) => {
        finish = ok
      }),
    cancelModel: (id) => canceled.push(id),
  })
  await f.rt.create(f.request('job-pause', [], { steps: [{ id: 'prd', runner: 'codex' }] }))
  f.rt.control(f.space.id, 'job-pause', 'pause')
  finish({ text: '{"sections":[{"title":"late","lines":[]}]}' })
  await wait(30)
  assert.equal(f.rt.list(f.space.id)[0].steps[0].asset, undefined)
  f.reopen()
  await f.until('job-pause', 'paused')
  f.rt.control(f.space.id, 'job-pause', 'resume')
  f.rt.control(f.space.id, 'job-pause', 'cancel')
  finish({ text: 'late' })
  await wait(30)
  assert.equal((await f.until('job-pause', 'canceled')).steps[0].asset, undefined)
  assert.equal(canceled.length, 2)
})
test('Figma only completes after a canvas receipt and Axure sources are archived before writing Office files', async (t) => {
  let accept
  const bridge = {
    pair: async (_key, payload, cb) => {
      assert.equal(payload.format, 'pmflow-design-v1')
      accept = cb
      return 'pair'
    },
    revoke() {},
    close() {},
  }
  const f = await fixture(t, { bridge, readAxure: async () => ({ text: '本机目录 · 对账主页' }) })
  await f.rt.create(f.request('job-canvas', ['axure', 'design', 'slides']))
  const j = await f.until('job-canvas', 'waiting')
  assert.equal(j.steps.at(-1).state, 'done')
  assert.equal(
    JSON.parse((await f.rt.file(f.space.id, j.id, 'axure')).bytes).text,
    '本机目录 · 对账主页',
  )
  assert.equal(await f.rt.pair(f.space.id, j.id), 'pair')
  accept({ nodeId: '17:2', fileName: '评审设计稿', link: '' })
  assert.equal(
    (await f.until(j.id, 'done')).steps.find((s) => s.id === 'design').receipt.nodeId,
    '17:2',
  )
})

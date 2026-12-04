import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { discoverModels, serviceCompletion, serviceURL } from '../desktop/service.mjs'
import { initialWorkspace } from '../src/domain/seed.ts'
import { applyChange, get, impacts, last, propose } from '../src/domain/engine.ts'
import { readFlow } from '../src/domain/artifacts.ts'

test('state edits reach the PRD, state diagram, prototype, and acceptance checklist', () => {
  const s = initialWorkspace().spaces[0]
  const req = s.requirements.find((r) => r.code === 'REQ-024')
  const schema = s.schemas.find((v) => v.reqId === req.id)
  const old = last(schema.versions)
  const change = propose(
    s,
    schema.id,
    { ...old.fields, states: '待生成 → 待核对\n待核对 → 已导出\n待核对 → 需补正\n需补正 → 待核对' },
    '增加补正分支',
  )
  const affected = impacts(s, change).filter((x) => x.affected)
  assert.deepEqual(
    affected.map((x) => x.artifact.kind).sort(),
    ['PRD', '状态机图', '交互原型', '验收清单'].sort(),
  )
  applyChange(s, change.id)
  const diagram = s.artifacts.find((a) => a.reqId === req.id && a.kind === '状态机图')
  const graph = readFlow(last(diagram.versions).body)
  assert.equal(graph.nodes.length, 4)
  assert.equal(graph.edges.length, 4)
  for (const { artifact } of affected)
    assert.match(last(get(s.artifacts, artifact.id).versions).body, /需补正/)
})
test('compatible HTTP adapter discovers models and makes a text-only completion', async () => {
  const seen = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    seen.push({ path: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null })
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify(
        req.url === '/v1/models'
          ? { data: [{ id: 'fixture-model' }] }
          : { choices: [{ message: { content: '测试返回' } }] },
      ),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/v1'
  try {
    assert.deepEqual(await discoverModels(url, 'fixture-key'), ['fixture-model'])
    assert.equal(
      await serviceCompletion(
        url,
        'fixture-key',
        { model: 'fixture-model', prompt: '合成测试' },
        new AbortController().signal,
      ),
      '测试返回',
    )
    assert.equal(seen[1].auth, 'Bearer fixture-key')
    assert.deepEqual(seen[1].body.messages, [{ role: 'user', content: '合成测试' }])
    assert.equal(seen[1].path, '/v1/chat/completions')
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
test('model endpoints bind credentials to an explicit service address', () => {
  assert.equal(serviceURL('http://localhost:1234/v1/'), 'http://localhost:1234/v1')
  assert.throws(() => serviceURL('http://example.com/v1'))
  assert.throws(() => serviceURL('https://key@example.com/v1'))
  assert.throws(() => serviceURL('https://example.com/v1?token=x'))
})

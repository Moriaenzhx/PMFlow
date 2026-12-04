import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readCatalog, serviceResult, tokenUsage } from '../desktop/service.mjs'
import { cliResult, runnerArgs } from '../desktop/runners.mjs'
import { endpointFor, reasoningFields, supportedEfforts } from '../shared/providers.mjs'
import { defaultSettings } from '../src/domain/types.ts'
import {
  catalogFor,
  estimate,
  effortOf,
  modelOf,
  setEffort,
  rateKey,
  resolveRunner,
  setSelection,
} from '../src/domain/models.ts'

async function localServer(handler, run) {
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const response = handler(req.url, raw ? JSON.parse(raw) : undefined)
    res.writeHead(response ? 200 : 404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(response || {}))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await run('http://127.0.0.1:' + server.address().port)
  } finally {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
}
test('Ollama discovers exact per-model options, skips embeddings and sends the selected think level', async () => {
  let payload
  await localServer(
    (path, body) => {
      if (path === '/api/tags')
        return { models: [{ name: 'gpt-oss:20b' }, { name: 'qwen3:8b' }, { name: 'embed' }] }
      if (path === '/api/show')
        return body.model === 'embed'
          ? { capabilities: ['embedding'] }
          : {
              capabilities: ['completion', 'thinking'],
              thinking: {
                values: body.model.startsWith('gpt') ? ['low', 'medium', 'high'] : [true, false],
              },
            }
      if (path === '/api/chat') {
        payload = body
        return {
          model: 'gpt-oss:20b',
          message: { content: '完成', thinking: 'internal' },
          prompt_eval_count: 10,
          eval_count: 4,
        }
      }
    },
    async (url) => {
      const c = await readCatalog('ollama', url)
      assert.deepEqual(c.models, ['gpt-oss:20b', 'qwen3:8b'])
      assert.deepEqual(c.levels['qwen3:8b'], ['on', 'off'])
      const result = await serviceResult(
        url,
        '',
        { runner: 'ollama', model: 'gpt-oss:20b', effort: 'high', prompt: '测试' },
        new AbortController().signal,
      )
      assert.equal(payload.think, 'high')
      assert.equal(result.text, '完成')
      assert.equal(result.usage.total, 14)
      assert.equal(result.cost, undefined)
    },
  )
})
test('LM Studio uses its live reasoning metadata and only message output; older versions retain compatibility', async () => {
  let payload
  await localServer(
    (path, body) => {
      if (path === '/api/v1/models')
        return {
          models: [
            {
              type: 'llm',
              key: 'local-a',
              capabilities: { reasoning: { allowed_options: ['off', 'on'] } },
            },
            { type: 'embedding', key: 'embed-a' },
          ],
        }
      if (path === '/api/v1/chat') {
        payload = body
        return {
          model_instance_id: 'local-a',
          output: [
            { type: 'reasoning', content: 'internal' },
            { type: 'message', content: 'OK' },
          ],
          stats: { input_tokens: 16, total_output_tokens: 8, reasoning_output_tokens: 2 },
        }
      }
    },
    async (url) => {
      const c = await readCatalog('lmstudio', url)
      assert.deepEqual(c.models, ['local-a'])
      assert.deepEqual(c.levels['local-a'], ['off', 'on'])
      const r = await serviceResult(
        url,
        '',
        { runner: 'lmstudio', model: 'local-a', effort: 'on', prompt: 'hello' },
        new AbortController().signal,
      )
      assert.equal(payload.reasoning, 'on')
      assert.equal(payload.store, false)
      assert.equal(r.text, 'OK')
      assert.equal(r.usage.total, 24)
    },
  )
  await localServer(
    (path) =>
      path === '/v1/models'
        ? { data: [{ id: 'legacy' }] }
        : path === '/v1/chat/completions'
          ? { choices: [{ message: { content: '旧服务' } }] }
          : undefined,
    async (url) => {
      assert.deepEqual((await readCatalog('lmstudio', url)).models, ['legacy'])
      assert.equal(
        (
          await serviceResult(
            url,
            '',
            { runner: 'lmstudio', model: 'legacy', prompt: 'hello' },
            new AbortController().signal,
          )
        ).text,
        '旧服务',
      )
    },
  )
})
test('domestic API routing encodes actual provider controls and keeps billing details intact', async () => {
  assert.equal(endpointFor('deepseek', 'https://elsewhere.test'), 'https://api.deepseek.com')
  assert.deepEqual(reasoningFields('qwen', 'medium'), { enable_thinking: true, thinking_budget: 4096 })
  assert.deepEqual(reasoningFields('glm', 'off'), { thinking: { type: 'disabled' } })
  assert.deepEqual(reasoningFields('kimi', 'on'), { thinking: { type: 'enabled' } })
  assert.deepEqual(reasoningFields('api', 'default'), {})
  assert.deepEqual(supportedEfforts('api', 'unknown'), ['default'])
  await localServer(
    (path, body) => {
      if (path === '/models')
        return { data: [{ id: 'deepseek-flash', effort: { supported_levels: ['high', 'max'] } }] }
      assert.equal(body.reasoning_effort, 'max')
      assert.equal(body.thinking.type, 'enabled')
      return {
        model: 'deepseek-flash',
        choices: [{ message: { content: '回答' } }],
        usage: {
          prompt_tokens: 40,
          completion_tokens: 20,
          total_tokens: 60,
          prompt_cache_hit_tokens: 10,
          completion_tokens_details: { reasoning_tokens: 5 },
          cost: 0.003,
          currency: 'CNY',
        },
      }
    },
    async (url) => {
      assert.deepEqual((await readCatalog('deepseek', url)).levels['deepseek-flash'], [
        'off',
        'high',
        'max',
      ])
      const r = await serviceResult(
        url,
        '',
        { runner: 'deepseek', model: 'deepseek-flash', prompt: '你好', effort: 'max' },
        new AbortController().signal,
      )
      assert.deepEqual(r.usage, { input: 40, output: 20, total: 60, cached: 10, reasoning: 5 })
      assert.deepEqual(r.cost, { amount: 0.003, currency: 'CNY' })
    },
  )
})
test('CLI usage counts cached input once, treats missing data separately from zero, and preserves recorded costs', () => {
  const claude = cliResult(
    'claude',
    JSON.stringify({
      result: 'done',
      usage: {
        input_tokens: 20,
        cache_creation_input_tokens: 16,
        cache_read_input_tokens: 4,
        output_tokens: 12,
      },
      modelUsage: { 'fixture-model': {} },
      total_cost_usd: 0.01,
    }),
  )
  assert.equal(claude.model, 'fixture-model')
  assert.equal(claude.usage.input, 40)
  assert.equal(claude.usage.total, 52)
  assert.equal(claude.cost.currency, 'USD')
  assert.ok(runnerArgs('claude', '', 'high').includes('json'))
  const codex = cliResult(
    'codex',
    [
      { type: 'item.completed', item: { type: 'agent_message', text: 'done' } },
      {
        type: 'turn.completed',
        usage: { input_tokens: 50, cached_input_tokens: 15, output_tokens: 5 },
      },
    ]
      .map((x) => JSON.stringify(x))
      .join('\n'),
    'test',
  )
  assert.equal(codex.usage.total, 55)
  assert.equal(codex.usage.cached, 15)
  assert.equal(tokenUsage(), undefined)
  assert.equal(tokenUsage(0, 0).total, 0)
  assert.equal(estimate(undefined, { input: 1, output: 2 }), undefined)
  assert.equal(
    estimate({ input: 1000000, cached: 500000, output: 500000 }, { input: 2, output: 8, cached: 1 })
      .amount,
    5.5,
  )
})
test('older settings retain strengths and custom credentials are scoped to each endpoint; unsupported strengths reset', () => {
  const settings = structuredClone(defaultSettings)
  settings.runner = 'codex'
  settings.effort = 'high'
  assert.equal(effortOf(settings, 'codex'), 'high')
  assert.equal(effortOf(settings, 'api'), 'default')
  settings.catalogs = { api: { models: ['private-model'], endpoint: 'https://first.test/v1' } }
  settings.endpoint = 'https://second.test/v1'
  assert.deepEqual(catalogFor(settings, 'api', []).models, [])
  settings.efforts = { ollama: 'high' }
  const runtime = [{ id: 'ollama', ready: true, models: ['small'], levels: { small: ['on', 'off'] } }]
  setSelection(settings, 'ollama', 'small', runtime, true)
  assert.equal(resolveRunner(settings, true), 'ollama')
  assert.equal(resolveRunner(settings), 'codex')
  assert.equal(effortOf(settings, 'ollama', true), 'default')
  setSelection(settings, 'codex', 'daily-model', [], false)
  setSelection(settings, 'codex', 'review-model', [], true)
  setEffort(settings, 'codex', 'low', true)
  assert.equal(modelOf(settings, 'codex'), 'daily-model')
  assert.equal(modelOf(settings, 'codex', true), 'review-model')
  assert.equal(effortOf(settings, 'codex'), 'high')
  assert.equal(effortOf(settings, 'codex', true), 'low')
  assert.notEqual(
    rateKey(settings, 'api', 'small'),
    rateKey({ ...settings, endpoint: 'https://first.test/v1' }, 'api', 'small'),
  )
})

test('Bailian reads text and final usage from a thinking model stream', async () => {
  let payload
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    payload = JSON.parse(raw)
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
    const events = [
      { model: 'qwen-plus', choices: [{ delta: { reasoning_content: 'internal' } }] },
      { choices: [{ delta: { content: '你好' } }] },
      { choices: [{ delta: { content: '世界' }, finish_reason: 'stop' }] },
      {
        choices: [],
        usage: {
          prompt_tokens: 8,
          completion_tokens: 5,
          total_tokens: 13,
          completion_tokens_details: { reasoning_tokens: 3 },
        },
      },
    ]
    for (const e of events) res.write('data: ' + JSON.stringify(e) + '\r\n\r\n')
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const r = await serviceResult(
      'http://127.0.0.1:' + server.address().port,
      '',
      { runner: 'qwen', model: 'qwen-plus', effort: 'high', prompt: '测试' },
      new AbortController().signal,
    )
    assert.equal(payload.thinking_budget, 8192)
    assert.equal(payload.stream_options.include_usage, true)
    assert.equal(r.text, '你好世界')
    assert.equal(r.usage.total, 13)
    assert.equal(r.usage.reasoning, 3)
    const failed = cliResult(
      'claude',
      JSON.stringify({
        is_error: true,
        usage: { input_tokens: 4, output_tokens: 0 },
        total_cost_usd: 0.001,
      }),
    )
    assert.ok(failed.error)
    assert.equal(failed.usage.total, 4)
    assert.equal(failed.cost.amount, 0.001)
  } finally {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
})

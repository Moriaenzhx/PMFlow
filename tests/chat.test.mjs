import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareChat, conversationId } from '../src/domain/chat.ts'
import { createSpace } from '../src/domain/engine.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import { modelInput, maxModelInput } from '../shared/conversation.mjs'
import { serviceResult } from '../desktop/service.mjs'
import { codexTextEvents, ollamaCompletion, streamedCompletion } from '../desktop/model-stream.mjs'

const question = '现在是在哪个项目里面'
const nav = { page: 'delivery' }
function turn(prompt, reply, thread = 'main', status = '完成') {
  return {
    id: prompt,
    title: prompt,
    at: '',
    runner: 'codex',
    prompt,
    reply,
    refs: [],
    conversationId: thread,
    status,
  }
}
test('Flow answers the current project and page, and labels explicitly attached PRD context', () => {
  const [space] = initialWorkspace().spaces
  const plan = prepareChat(space, nav, question)
  assert.match(plan.localReply, /企业设备管理平台.*交付跟进/)
  assert.deepEqual(
    plan.messages.map((m) => m.role),
    ['system', 'user'],
  )
  assert.ok(plan.messages[1].content.startsWith(question))
  assert.deepEqual(plan.location, { 项目: space.title, 页面: '交付跟进', 当前记录: undefined })
  const prd = space.artifacts.find((a) => a.kind === 'PRD')
  const attached = space.sources[0]
  const follow = prepareChat(space, { page: 'design', id: prd.id }, '说说这份文件', [attached.id])
  assert.equal(follow.location.当前记录, prd.title)
  assert.deepEqual(
    follow.context.slice(0, 2).map((c) => c.id),
    [attached.id, prd.id],
  )
})

test('only completed turns from the active conversation are sent, including after a model switch', () => {
  const space = createSpace('设备'),
    other = createSpace('用户运营')
  space.runs = [
    turn('失败的提问', '私密错误文本', 'main', '失败'),
    turn('已停止的提问', '不完整回复', 'main', '已停止'),
    turn('别的话题', '别的回答', 'other'),
    { ...turn('旧草案', '不相关草案'), conversationId: undefined },
    turn('第二个问题', '答复二'),
    { ...turn('第一个问题', '答复一'), runner: 'local' },
  ]
  const plan = prepareChat(space, nav, '接着聊')
  assert.equal(plan.historyCount, 2)
  assert.deepEqual(plan.messages.slice(1, -1), [
    { role: 'user', content: '第一个问题' },
    { role: 'assistant', content: '答复一' },
    { role: 'user', content: '第二个问题' },
    { role: 'assistant', content: '答复二' },
  ])
  const input = modelInput({ messages: plan.messages })
  assert.deepEqual(input.messages, plan.messages)
  assert.ok(input.prompt.includes('答复一'))
  assert.doesNotMatch(input.prompt, /私密错误文本|不完整回复|不相关草案|别的回答/)
  assert.equal(prepareChat(other, nav, '接着聊').historyCount, 0)
  space.activeConversationId = 'other'
  assert.equal(conversationId(space), 'other')
  assert.equal(prepareChat(space, nav, '接着聊').messages[2].content, '别的回答')
})

test('transcripts preserve complete pairs and the latest question within the real CLI input budget', () => {
  const space = createSpace('容量测试')
  space.runs = Array.from({ length: 16 }, (_, i) => turn('问题' + i, '回答' + i))
  assert.equal(prepareChat(space, nav, '继续').historyCount, 12)
  for (const r of space.runs) r.reply = '"'.repeat(15000) + r.prompt
  const plan = prepareChat(space, nav, '再解释一下')
  const { prompt } = modelInput({ messages: plan.messages })
  assert.ok(prompt.length <= maxModelInput)
  assert.ok(plan.historyCount >= 1)
  assert.ok(plan.messages.at(-2).content.endsWith('问题0'))
  const attached = initialWorkspace().spaces[0].sources[0]
  space.sources = [{ ...attached, body: '"'.repeat(2000) }]
  const longQuestion = '帮我润色这段话。' + '文'.repeat(37000)
  const limited = prepareChat(space, nav, longQuestion, [attached.id])
  assert.ok(limited.messages.at(-1).content.startsWith(longQuestion))
  assert.ok(modelInput({ messages: limited.messages }).prompt.length <= maxModelInput)
  assert.equal(limited.context.length, limited.refs.length)
  assert.throws(() => prepareChat(space, nav, '字'.repeat(maxModelInput)), /缩短/)
  assert.throws(
    () => modelInput({ messages: [{ role: 'assistant', content: '错误角色' }] }),
    /消息格式/,
  )
  assert.deepEqual(modelInput({ prompt: '已有单次任务' }).messages, [
    { role: 'user', content: '已有单次任务' },
  ])
})

test('model adapters forward native conversation roles and preserve the transcript on single-input runners', async (t) => {
  const space = createSpace('当前项目')
  space.runs.push(turn('待办有几个', '有两项'))
  const { messages } = prepareChat(space, nav, '第二项是什么')
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push(JSON.parse(options.body))
    return Response.json(
      url.endsWith('/api/chat')
        ? { message: { content: 'Ollama' } }
        : url.endsWith('/api/v1/chat')
          ? { output: [{ type: 'message', content: 'Studio' }] }
          : {
              choices: [{ message: { content: '兼容服务' } }],
              usage: { prompt_tokens: 10, completion_tokens: 2 },
            },
    )
  })
  for (const runner of ['api', 'ollama', 'lmstudio']) {
    const result = await serviceResult(
      'http://127.0.0.1:18080',
      '',
      { runner, model: 'test', messages },
      new AbortController().signal,
    )
    assert.ok(result.text)
  }
  assert.deepEqual(sent[0].messages, messages)
  assert.deepEqual(sent[1].messages, messages)
  assert.equal(sent[2].input, modelInput({ messages }).prompt)
  assert.equal(sent[2].store, false)
})

test('live replies show answer text across partial UTF-8 frames, capture usage and detect truncated streams', async () => {
  const parts = []
  const events = [
    { choices: [{ delta: { reasoning_content: '隐藏' } }] },
    { choices: [{ delta: { content: '你好' } }] },
    { choices: [{ delta: { content: '世界' }, finish_reason: 'stop' }] },
    { choices: [], usage: { total_tokens: 15 } },
  ]
  const bytes = Buffer.from(
    events.map((e) => 'data: ' + JSON.stringify(e) + '\r\n\r\n').join('') + 'data: [DONE]\n\n',
  )
  const chunks = [...bytes].map((b) => Buffer.from([b]))
  const result = await streamedCompletion(chunks, (s) => parts.push(s))
  assert.deepEqual(parts, ['你好', '世界'])
  assert.equal(result.usage.total_tokens, 15)
  await assert.rejects(streamedCompletion([Buffer.from('data: {"choices":[]}\n\n')]), /未完整/)
  const output = []
  const receive = codexTextEvents((s) => output.push(s))
  const event = (type, item) => JSON.stringify({ type, item }) + '\n'
  receive(
    event('item.completed', { id: 'r', type: 'reasoning', text: '隐藏' }) +
      event('item.updated', { id: 'a', type: 'agent_message', text: '第' }).slice(0, -2),
  )
  receive('}\n' + event('item.completed', { id: 'a', type: 'agent_message', text: '第一项' }))
  assert.equal(output.join(''), '第一项')
  const ollama = await ollamaCompletion(
    [
      Buffer.from(
        '{"message":{"thinking":"隐藏","content":"答"},"done":false}\n{"done":true,"eval_count":2}\n',
      ),
    ],
    (s) => output.push(s),
  )
  assert.equal(ollama.message.content, '答')
  assert.equal(ollama.eval_count, 2)
})

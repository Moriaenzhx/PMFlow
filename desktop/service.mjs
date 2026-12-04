import { reasoningFields } from '../shared/providers.mjs'
import { modelInput } from '../shared/conversation.mjs'
import { ollamaCompletion, streamedCompletion } from './model-stream.mjs'

export function serviceURL(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('请填写完整的模型服务地址。')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && local))
  )
    throw new Error('远程服务请使用 HTTPS，本机服务可使用 localhost 的 HTTP 地址。')
  return url.href.replace(/\/+$/, '')
}

async function jsonRequest(baseURL, key, route, payload, signal, onText) {
  const base = serviceURL(baseURL)
  const res = await fetch(base + '/' + route, {
    method: payload ? 'POST' : 'GET',
    redirect: 'error',
    signal,
    headers: {
      Accept: payload?.stream
        ? 'text/event-stream, application/x-ndjson, application/json'
        : 'application/json',
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  })
  if (!res.ok) {
    await res.body?.cancel()
    const error = new Error('模型服务返回 HTTP ' + res.status + '，请检查服务地址、模型及凭据。')
    error.status = res.status
    throw error
  }
  const type = res.headers.get('content-type') || ''
  if (payload?.stream && type.includes('text/event-stream'))
    return streamedCompletion(res.body, onText)
  if (payload?.stream && type.includes('ndjson')) return ollamaCompletion(res.body, onText)
  let size = 0
  const parts = []
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > 4_000_000) throw new Error('模型响应超过大小限制。')
    parts.push(Buffer.from(chunk))
  }
  const body = Buffer.concat(parts).toString('utf8')
  try {
    return JSON.parse(body)
  } catch {
    throw new Error('服务未返回有效的 JSON。')
  }
}
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : undefined)
export function tokenUsage(input, output, total, cached, reasoning) {
  const usage = {
    input: count(input),
    output: count(output),
    cached: count(cached),
    reasoning: count(reasoning),
    total:
      count(total) ??
      (count(input) !== undefined && count(output) !== undefined ? input + output : undefined),
  }
  return Object.values(usage).some((v) => v !== undefined) ? usage : undefined
}
export function reportedCost(amount, currency) {
  if (
    typeof amount === 'number' &&
    Number.isFinite(amount) &&
    amount >= 0 &&
    ['USD', 'CNY'].includes(currency)
  )
    return { amount, currency }
}
function chatCatalog(data, runner = 'api') {
  if (!Array.isArray(data.data)) throw new Error('模型列表格式无效，请确认服务基础地址。')
  const models = [],
    levels = Object.create(null)
  for (const row of data.data.slice(0, 500)) {
    if (typeof row?.id !== 'string' || !row.id || /embedding|rerank/i.test(row.id)) continue
    models.push(row.id)
    const reasoning = row.effort || row.reasoning
    if (Array.isArray(reasoning?.supported_levels))
      levels[row.id] = [...(runner === 'deepseek' ? ['off'] : []), ...reasoning.supported_levels]
  }
  return { models: [...new Set(models)], levels }
}
export async function discoverModels(url, key = '') {
  return (await readCatalog('api', url, key)).models
}
export async function readCatalog(runner, url, key = '', signal = AbortSignal.timeout(12000)) {
  if (runner === 'ollama') {
    const data = await jsonRequest(url, key, 'api/tags', null, signal)
    if (!Array.isArray(data.models)) throw new Error('Ollama 模型目录格式无效。')
    const names = [
      ...new Set(data.models.map((m) => m.name || m.model).filter((n) => typeof n === 'string')),
    ].slice(0, 500)
    const levels = Object.create(null),
      embeddings = new Set()
    let index = 0
    // Model metadata is local. Limit simultaneous requests and share one discovery deadline.
    async function inspect() {
      while (index < names.length && !signal.aborted) {
        const model = names[index++]
        try {
          const info = await jsonRequest(url, key, 'api/show', { model }, signal)
          if (Array.isArray(info.capabilities) && !info.capabilities.includes('completion'))
            embeddings.add(model)
          if (Array.isArray(info.thinking?.values)) {
            const values = info.thinking.values
            levels[model] =
              values.length === 1 && values[0] === false
                ? []
                : values.map((v) => (v === true ? 'on' : v === false ? 'off' : v))
          } else if (info.capabilities?.includes('thinking')) {
            levels[model] = /gpt-oss/i.test(model) ? ['low', 'medium', 'high'] : ['off', 'on']
          }
        } catch {}
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, names.length) }, inspect))
    return { models: names.filter((n) => !embeddings.has(n)), levels }
  }
  if (runner === 'lmstudio') {
    try {
      const data = await jsonRequest(url, key, 'api/v1/models', null, signal)
      if (!Array.isArray(data.models)) throw new Error('LM Studio 模型目录格式无效。')
      const models = [],
        levels = Object.create(null)
      for (const row of data.models.slice(0, 500)) {
        if (row.type !== 'llm' || typeof row.key !== 'string') continue
        models.push(row.key)
        levels[row.key] = row.capabilities?.reasoning?.allowed_options || []
      }
      return { models, levels }
    } catch (error) {
      if (![404, 405].includes(error.status)) throw error
      return chatCatalog(await jsonRequest(url, key, 'v1/models', null, signal))
    }
  }
  return chatCatalog(await jsonRequest(url, key, 'models', null, signal), runner)
}
export async function serviceResult(url, key, request, signal, onText) {
  if (typeof request.model !== 'string' || !request.model.trim()) throw new Error('请先选择模型。')
  const { runner = 'api', effort = 'default' } = request
  const model = request.model.trim()
  const options = reasoningFields(runner, effort)
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(180000)])
  const { messages, prompt } = modelInput(request)
  let result
  if (runner === 'ollama') {
    const data = await jsonRequest(
      url,
      key,
      'api/chat',
      { model, messages, stream: !!onText, ...options },
      timeout,
      onText,
    )
    result = {
      text: data.message?.content,
      model: data.model,
      usage: tokenUsage(data.prompt_eval_count, data.eval_count),
    }
  } else if (runner === 'lmstudio') {
    try {
      const data = await jsonRequest(
        url,
        key,
        'api/v1/chat',
        { model, input: prompt, store: false, integrations: [], ...options },
        timeout,
      )
      const stats = data.stats || {}
      result = {
        text: data.output
          ?.filter((v) => v.type === 'message')
          .map((v) => v.content)
          .join('\n'),
        model: data.model_instance_id,
        usage: tokenUsage(
          stats.input_tokens,
          stats.total_output_tokens,
          undefined,
          stats.cached_input_tokens,
          stats.reasoning_output_tokens,
        ),
      }
    } catch (error) {
      if (![404, 405].includes(error.status) || effort !== 'default') throw error
    }
  }
  if (!result) {
    const complete = (stream) =>
      jsonRequest(
        url,
        key,
        runner === 'lmstudio' ? 'v1/chat/completions' : 'chat/completions',
        {
          model,
          messages,
          stream,
          ...(stream && { stream_options: { include_usage: true } }),
          ...options,
        },
        timeout,
        onText,
      )
    let data
    try {
      data = await complete(!!onText || runner === 'qwen')
    } catch (error) {
      // Some compatible endpoints reject the streaming parameters before accepting a request.
      if (!onText || runner === 'qwen' || ![400, 422].includes(error.status)) throw error
      data = await complete(false)
    }
    const u = data.usage || {}
    result = {
      text: data.choices?.[0]?.message?.content,
      model: data.model,
      usage: tokenUsage(
        u.prompt_tokens,
        u.completion_tokens,
        u.total_tokens,
        u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cached_tokens,
        u.completion_tokens_details?.reasoning_tokens,
      ),
      cost: reportedCost(u.cost_usd, 'USD') ?? reportedCost(u.cost, u.currency),
    }
  }
  return {
    ...result,
    model: result.model || model,
    text: typeof result.text === 'string' ? result.text.trim().slice(0, 90000) : '',
  }
}
export async function serviceCompletion(url, key, request, signal) {
  const result = await serviceResult(url, key, request, signal)
  if (!result.text) throw new Error('模型服务未返回文本草案。')
  return result.text
}

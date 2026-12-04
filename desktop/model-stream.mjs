async function* frames(body, separator) {
  const decoder = new TextDecoder()
  let buffer = '',
    size = 0
  for await (const chunk of body) {
    size += chunk.length
    if (size > 4_000_000) throw new Error('模型响应超过大小限制。')
    const parts = (buffer + decoder.decode(chunk, { stream: true })).split(separator)
    buffer = parts.pop()
    for (const part of parts) if (part.trim()) yield part
  }
  buffer += decoder.decode()
  if (buffer.trim()) yield buffer
}

export async function streamedCompletion(body, onText) {
  let text = '',
    usage,
    model,
    finished = false
  for await (const frame of frames(body, /\r?\n\r?\n/)) {
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
      .trim()
    if (!data) continue
    if (data === '[DONE]') {
      finished = true
      continue
    }
    const event = JSON.parse(data)
    if (event.error) throw new Error('服务中断了本次推理。')
    const choice = event.choices?.[0]
    if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
      text += choice.delta.content
      onText?.(choice.delta.content)
    }
    if (choice?.finish_reason) finished = true
    if (event.usage) usage = event.usage
    if (event.model) model = event.model
  }
  if (!finished) throw new Error('模型响应未完整结束，请重试。')
  return { model, usage, choices: [{ message: { content: text } }] }
}

export async function ollamaCompletion(body, onText) {
  let text = '',
    final
  for await (const line of frames(body, /\r?\n/)) {
    const event = JSON.parse(line)
    if (event.error) throw new Error('Ollama 中断了本次推理。')
    if (typeof event.message?.content === 'string' && event.message.content) {
      text += event.message.content
      onText?.(event.message.content)
    }
    if (event.done) final = event
  }
  if (!final) throw new Error('模型响应未完整结束，请重试。')
  return { ...final, message: { content: text } }
}

export function codexTextEvents(onText) {
  let buffer = ''
  const sent = new Map()
  return (chunk) => {
    const lines = (buffer + chunk).split(/\r?\n/)
    buffer = lines.pop()
    for (const line of lines) {
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      const item = event.item
      if (
        !['item.updated', 'item.completed'].includes(event.type) ||
        item?.type !== 'agent_message' ||
        typeof item.text !== 'string' ||
        !item.text
      )
        continue
      const previous = sent.get(item.id) || ''
      if (!item.text.startsWith(previous)) continue
      const part = item.text.slice(previous.length)
      if (part) {
        onText((!previous && sent.size ? '\n\n' : '') + part)
        sent.set(item.id, item.text)
      }
    }
  }
}

export const maxModelInput = 40000

// CLI runners and LM Studio's native endpoint accept one text input per call.
export function conversationText(messages) {
  return (
    messages[0].content +
    '\n\n以下消息按时间排列，请回复最后一条用户消息。\n' +
    JSON.stringify(messages.slice(1))
  )
}

export function modelInput(request) {
  if (request.messages === undefined) {
    const prompt = request.prompt
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > maxModelInput)
      throw new Error('上下文长度超出限制。')
    return { prompt, messages: [{ role: 'user', content: prompt }] }
  }
  const messages = request.messages
  if (
    request.prompt !== undefined ||
    !Array.isArray(messages) ||
    messages.length < 2 ||
    messages.length > 26 ||
    messages.length % 2 !== 0 ||
    messages.some(
      (message, i) =>
        !message ||
        message.role !== (i === 0 ? 'system' : i % 2 ? 'user' : 'assistant') ||
        typeof message.content !== 'string' ||
        !message.content.trim() ||
        message.content.length > maxModelInput,
    )
  )
    throw new Error('对话消息格式无效。')
  const prompt = conversationText(messages)
  if (prompt.length > maxModelInput) throw new Error('对话内容太长，请缩短这条消息。')
  return { prompt, messages }
}

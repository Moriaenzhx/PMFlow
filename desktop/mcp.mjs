async function rpcResult(response, id, name) {
  if (!response.ok) throw new Error(name + ' 请求失败（HTTP ' + response.status + '）。')
  if (id == null) {
    await response.body?.cancel()
    return
  }
  let packet
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const decoder = new TextDecoder()
    let buffer = '',
      size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > 4 * 1024 * 1024) throw new Error('MCP 响应过大。')
      buffer += decoder.decode(chunk, { stream: true })
      let end
      while ((end = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, end.index)
        buffer = buffer.slice(end.index + end[0].length)
        const data = block
          .split(/\r?\n/)
          .filter((s) => s.startsWith('data:'))
          .map((s) => s.slice(5).trimStart())
          .join('\n')
        if (data) {
          const value = JSON.parse(data)
          if (value.id === id) {
            packet = value
            break
          }
        }
      }
      if (packet) break
    }
  } else {
    const chunks = []
    let total = 0
    for await (const chunk of response.body || []) {
      total += chunk.length
      if (total > 4 * 1024 * 1024) throw new Error('MCP 响应过大。')
      chunks.push(chunk)
    }
    packet = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }
  if (!packet || packet.id !== id || packet.error)
    throw new Error(name + '：' + (packet?.error?.message || '未返回请求的内容。'))
  return packet.result
}
export async function withMcp(
  url,
  { name, server, fetcher = fetch, signal, connectionError },
  use,
) {
  let session = '',
    version = '2025-03-26',
    seq = 0
  const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': version,
    ...(session && { 'Mcp-Session-Id': session }),
  })
  async function rpc(method, params, notification = false) {
    const id = notification ? undefined : ++seq
    const timeout = AbortSignal.timeout(12000)
    let response
    try {
      response = await fetcher(url, {
        method: 'POST',
        redirect: 'error',
        headers: headers(),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new Error(connectionError || '无法连接 ' + name + '。')
    }
    session = response.headers.get('mcp-session-id') || session
    return rpcResult(response, id, name)
  }
  try {
    const init = await rpc('initialize', {
      protocolVersion: version,
      clientInfo: { name: 'PMFlow', version: '0.1' },
      capabilities: {},
    })
    if (!server.test(init?.serverInfo?.name || ''))
      throw new Error('此服务未被识别为 ' + name + '。')
    version = init.protocolVersion
    await rpc('notifications/initialized', {}, true)
    const tools = [],
      seen = new Set()
    let cursor
    do {
      const page = await rpc('tools/list', cursor ? { cursor } : {})
      if (!Array.isArray(page.tools) || seen.has(page.nextCursor) || seen.size >= 100)
        throw new Error('MCP 工具目录无效。')
      tools.push(...page.tools)
      cursor = page.nextCursor
      if (cursor) seen.add(cursor)
    } while (cursor && tools.length < 500)
    return await use({
      tools,
      call: (tool, args) => {
        if (!tools.some((t) => t.name === tool)) throw new Error(name + ' 未提供此工具。')
        return rpc('tools/call', { name: tool, arguments: args })
      },
    })
  } finally {
    if (session)
      await fetcher(url, {
        method: 'DELETE',
        headers: headers(),
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      }).catch(() => {})
  }
}
export function mcpText(result) {
  const text =
    (result.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n') ||
    (result.structuredContent && JSON.stringify(result.structuredContent, null, 2)) ||
    ''
  if (result.isError || !text.trim()) throw new Error(text.slice(0, 500) || 'MCP 未返回内容。')
  if (text.length > 500000) throw new Error('MCP 内容过长。')
  return text
}
export async function figmaSelection(signal) {
  return withMcp(
    'http://127.0.0.1:3845/mcp',
    {
      name: 'Figma',
      server: /figma/i,
      signal,
      connectionError: '请在 Figma 桌面端启用本机 MCP 并选中画板，或填写已授权的 Figma 设计链接。',
    },
    async ({ call }) => mcpText(await call('get_metadata', {})),
  )
}
export function figmaTools() {
  return withMcp(
    'http://127.0.0.1:3845/mcp',
    { name: 'Figma', server: /figma/i },
    async ({ tools }) => tools.map((t) => t.name),
  )
}

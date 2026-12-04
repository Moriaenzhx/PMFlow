import { createHash } from 'node:crypto'

export const digest = (value) => createHash('sha256').update(value).digest('hex')
export function id(value, label = '资源 ID') {
  if (typeof value !== 'string' || !/^[\w-]{1,200}$/.test(value)) throw new Error(label + ' 无效。')
  return value
}
export function webLink(value, domains) {
  let url
  try {
    url = new URL(String(value).trim())
  } catch {
    throw new Error('请粘贴完整的 HTTPS 分享链接。')
  }
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !domains.some((d) => url.hostname === d || url.hostname.endsWith('.' + d))
  )
    throw new Error('链接域名与所选平台不匹配。')
  return url
}
export function jiraSite(value) {
  const url = webLink(value, ['atlassian.net'])
  if (!/^[a-z0-9-]+\.atlassian\.net$/.test(url.hostname))
    throw new Error('请填写 Jira Cloud 站点地址。')
  return url.origin
}
export async function bytes(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('资源太大，请选择更小的画板或资料。')
  }
  const parts = []
  let length = 0
  for await (const part of response.body || []) {
    length += part.length
    if (length > limit) throw new Error('资源太大，请选择更小的画板或资料。')
    parts.push(part)
  }
  return Buffer.concat(parts, length)
}
export function transport(fetcher = fetch) {
  const paused = new Map()
  function quotaError(until) {
    const error = new Error(
      '平台已限流，可在 ' + new Date(until).toLocaleString('zh-CN') + ' 后重试。',
    )
    error.definitive = true
    error.httpStatus = 429
    return error
  }
  async function request(url, headers = {}, body, method = body === undefined ? 'GET' : 'POST') {
    const quota = digest(new URL(url).origin + JSON.stringify(headers))
    if ((paused.get(quota) || 0) > Date.now()) throw quotaError(paused.get(quota))
    const response = await fetcher(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    })
    if (response.status === 429) {
      const retry = response.headers.get('retry-after') || '60'
      const until = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry)
      const deadline = Number.isFinite(until) ? until : Date.now() + 60000
      paused.set(quota, deadline)
      await response.body?.cancel()
      throw quotaError(deadline)
    }
    const text = (await bytes(response, 12 * 1024 * 1024)).toString('utf8')
    let data
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      throw new Error('平台返回无效响应（HTTP ' + response.status + '）。')
    }
    const code = data.code ?? data.err_code ?? data.error?.code
    if (!response.ok || (code != null && Number(code) !== 0) || data.err === true) {
      const detail =
        data.msg ||
        data.err_msg ||
        data.error?.msg ||
        data.errorMessages?.join('，') ||
        data.message ||
        (typeof data.err === 'string' && data.err)
      const error = new Error(
        '平台请求失败（' +
          (code || response.status) +
          '）' +
          (detail ? '：' + String(detail).slice(0, 300) : '，请检查访问权限和资源链接。'),
      )
      error.definitive = response.status < 500
      error.httpStatus = response.status
      throw error
    }
    return data
  }
  return request
}
export function figmaTarget(value) {
  const url = webLink(value, ['figma.com'])
  const [, type, key] = url.pathname.split('/')
  if (!['design', 'file', 'proto', 'board', 'slides'].includes(type))
    throw new Error('请使用 Figma 文件或画板分享链接。')
  const node = (url.searchParams.get('node-id') || '').replace(/^(\d+)-(\d+)$/, '$1:$2')
  if (node && !/^[\w:;-]{1,200}$/.test(node)) throw new Error('画板 ID 无效。')
  return { key: id(key), node }
}
export function tableText(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(tableText).join('')
  return value?.text || value?.name || ''
}

import { bytes, figmaTarget, webLink } from './connector-http.mjs'

export async function readFigma({ token, link, selected, previous, request, fetcher, saveImage }) {
  const { key, node } = figmaTarget(link)
  const headers = { 'X-Figma-Token': token }
  const base = 'https://api.figma.com/v1'
  if (selected && !/^[\w:;-]{1,200}$/.test(selected)) throw new Error('画板 ID 无效。')
  let file,
    frames = [],
    canReadMetadata = previous?.key === key ? previous.canReadMetadata : undefined
  if (previous?.key === key && previous.image && previous.version && canReadMetadata !== false) {
    try {
      const meta = (await request(base + '/files/' + key + '/meta', headers)).file
      canReadMetadata = true
      if (meta?.version === previous.version) {
        file = { name: meta.name || previous.name, version: previous.version }
        frames = [...previous.frames]
      }
    } catch (e) {
      if (e.httpStatus !== 403 && e.httpStatus !== 404) throw e
      canReadMetadata = false
    }
  }
  file ||= await request(base + '/files/' + key + '?depth=3', headers)
  function listFrames(nodes, page) {
    for (const child of nodes || []) {
      if (
        ['FRAME', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'GROUP'].includes(child.type)
      )
        frames.push({ id: child.id, name: child.name, page })
      if (child.type === 'SECTION' || child.type === 'GROUP')
        listFrames(child.children, page + ' / ' + child.name)
    }
  }
  for (const page of file.document?.children || []) {
    listFrames(page.children, page.name)
  }
  const chosen = selected || node || frames[0]?.id
  if (chosen && !frames.some((f) => f.id === chosen)) {
    const result = await request(
      base + '/files/' + key + '/nodes?depth=1&ids=' + encodeURIComponent(chosen),
      headers,
    )
    const found = result.nodes?.[chosen]?.document
    if (!found) throw new Error('画板已删除或无法访问，请重新选择画板。')
    frames.unshift({ id: chosen, name: found.name, page: '链接中的节点' })
  }
  const notes = []
  let image = ''
  if (
    chosen &&
    previous?.key === key &&
    previous.selected === chosen &&
    previous.version &&
    previous.version === file.version &&
    /^[0-9a-f]{64}$/.test(previous.image || '')
  )
    image = previous.image
  else if (chosen) {
    const images = await request(
      base + '/images/' + key + '?format=png&scale=0.75&ids=' + encodeURIComponent(chosen),
      headers,
    )
    const target = images.images?.[chosen]
    if (target) {
      const url = webLink(target, ['figma.com', 'amazonaws.com', 'figmausercontent.com'])
      const res = await fetcher(url.href, { redirect: 'error', signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error('Figma 预览图下载失败，请刷新。')
      const buffer = await bytes(res, 16 * 1024 * 1024)
      if (!buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
        throw new Error('Figma 未返回 PNG 预览图。')
      image = await saveImage(buffer)
    } else notes.push('该节点当前没有可渲染的图像。')
  }
  let comments
  try {
    const result = await request(base + '/files/' + key + '/comments', headers)
    comments = (result.comments || []).map((c) => ({
      id: c.id,
      text: c.message,
      author: c.user?.handle || '',
      at: c.created_at,
      resolved: !!c.resolved_at,
      node: c.client_meta?.node_id || '',
    }))
  } catch (error) {
    notes.push('评论未刷新。' + error.message)
  }
  return {
    key,
    name: file.name,
    canReadMetadata,
    version: file.version || '',
    frames,
    selected: chosen || '',
    image,
    comments: comments ?? (previous?.key === key ? previous.comments || [] : []),
    note: notes.join(' '),
    at: new Date().toISOString(),
  }
}

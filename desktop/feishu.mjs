import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { digest, id, tableText, webLink } from './connector-http.mjs'

const api = 'https://open.feishu.cn/open-apis'
const keyPattern = /^[\w-]{1,200}$/
export async function feishuResource(value, kind, call) {
  const url = webLink(value, ['feishu.cn'])
  const [, type, token] = url.pathname.split('/')
  id(token)
  if (type === 'wiki') {
    const data = await call('/wiki/v2/spaces/get_node?token=' + token)
    if (data.node?.obj_type !== kind) throw new Error('知识库链接的资源类型不匹配。')
    return { url, token: id(data.node.obj_token) }
  }
  if (type !== (kind === 'bitable' ? 'base' : kind))
    throw new Error('请使用飞书新版文档或多维表格的分享链接。')
  return { url, token }
}
function textBlock(kind, content) {
  const types = { text: 2, heading1: 3, heading2: 4, heading3: 5, bullet: 12, ordered: 13 }
  const name = Object.hasOwn(types, kind) ? kind : 'text'
  return { block_type: types[name], [name]: { elements: [{ text_run: { content } }] } }
}
export function publicationBlocks(lines) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('文档没有可发布的正文。')
  const blocks = []
  for (const line of lines) {
    if (typeof line?.text !== 'string') throw new Error('文档段落格式无效。')
    const chars = Array.from(line.text.trim())
    for (let i = 0; i < chars.length; i += 1500)
      blocks.push(textBlock(line.kind, chars.slice(i, i + 1500).join('')))
  }
  if (!blocks.length || blocks.length > 3000) throw new Error('请选择 1–3000 个文本块的文档。')
  return blocks
}
export function feishuClient(request, headers) {
  const call = async (route, body, method) =>
    (await request(api + route, headers, body, method)).data
  async function document(link) {
    const { token } = await feishuResource(link, 'docx', call)
    const [meta, raw] = await Promise.all([
      call('/docx/v1/documents/' + token),
      call('/docx/v1/documents/' + token + '/raw_content'),
    ])
    return {
      key: token,
      title: meta.document.title,
      text: raw.content,
      revision: meta.document.revision_id,
    }
  }
  async function table(link, titleField, statusField) {
    const { token, url } = await feishuResource(link, 'bitable', call)
    const tableId = id(url.searchParams.get('table'), '数据表 ID（链接中的 table）')
    if (!titleField?.trim() || !statusField?.trim() || titleField === statusField)
      throw new Error('请填写两个不同的标题和状态列名。')
    const base = '/bitable/v1/apps/' + token + '/tables/' + tableId
    return {
      base,
      record: url.searchParams.get('record') || url.searchParams.get('record_id') || '',
      url,
    }
  }
  function row(record, titleField, statusField) {
    if (!record?.record_id || !record.fields) throw new Error('飞书返回的记录缺少 ID 或字段。')
    return {
      title: tableText(record.fields[titleField]) || record.record_id,
      state: tableText(record.fields[statusField]),
      id: record.record_id,
    }
  }
  async function records({ link, titleField, statusField, cursor }) {
    const { base, url } = await table(link, titleField, statusField)
    const page = await call(
      base +
        '/records/search?page_size=100' +
        (cursor ? '&page_token=' + encodeURIComponent(cursor) : ''),
      { field_names: [titleField, statusField] },
    )
    return {
      rows: (page.items || []).map((item) => {
        const ref = new URL(url)
        ref.searchParams.set('record', id(item.record_id))
        return { ...row(item, titleField, statusField), link: ref.href }
      }),
      cursor: page.has_more ? page.page_token : '',
    }
  }
  async function tableTask(ref) {
    const { base, record } = await table(ref.link, ref.titleField, ref.statusField)
    const route = base + '/records/' + id(record, '记录 ID（链接中的 record）')
    const data = await call(route)
    const current = row(data.record, ref.titleField, ref.statusField)
    let cursor = '',
      field
    do {
      const fields = await call(
        base +
          '/fields?page_size=100' +
          (cursor ? '&page_token=' + encodeURIComponent(cursor) : ''),
      )
      field = fields.items?.find((f) => f.field_name === ref.statusField)
      const next = fields.has_more ? fields.page_token : ''
      if (next && cursor === next) throw new Error('飞书字段分页异常。')
      cursor = next
    } while (!field && cursor)
    if (!field || ![1, 3].includes(field.type)) throw new Error('状态列须为可编辑的文本或单选列。')
    const choices = (field.property?.options || []).map((o) => ({ value: o.name, label: o.name }))
    return {
      title: current.title,
      state: current.state,
      label: current.state || '空',
      choices,
      free: field.type === 1,
      write: (value) => call(route, { fields: { [ref.statusField]: value } }, 'PUT'),
    }
  }
  return { call, document, records, tableTask }
}

export function publisher(folder) {
  const pending = new Map()
  async function publish(call, account, req) {
    const blocks = publicationBlocks(req.lines)
    const folderToken = String(req.folder || '').trim()
    if (folderToken && !keyPattern.test(folderToken)) throw new Error('飞书文件夹 Token 无效。')
    const target = req.link ? (await feishuResource(req.link, 'docx', call)).token : ''
    const key = digest(
      JSON.stringify([account, id(req.artifact), req.title, target || folderToken, blocks]),
    )
    if (pending.has(key)) return pending.get(key)
    async function writeDocument() {
      const file = path.join(folder, key + '.json')
      const save = async (value) => {
        const tmp = file + '.' + randomUUID()
        await writeFile(tmp, JSON.stringify(value), { mode: 0o600 })
        await rename(tmp, file)
      }
      let job
      try {
        job = JSON.parse(await readFile(file, 'utf8'))
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
      if (!job) {
        job = {
          doc: target,
          next: 0,
          tokens: Array.from({ length: Math.ceil(blocks.length / 50) }, () => randomUUID()),
        }
        await save(job)
      }
      if (!job.doc) {
        if (job.creating)
          throw new Error('上次创建文档的结果未确认。请在飞书核对，并填入已有文档链接继续发布。')
        job.creating = true
        await save(job)
        let created
        try {
          created = await call('/docx/v1/documents', {
            title: req.title,
            ...(folderToken && { folder_token: folderToken }),
          })
        } catch (e) {
          // A definitive API rejection did not create a document; a network interruption is ambiguous.
          if (e.definitive) {
            job.creating = false
            await save(job)
          }
          throw e
        }
        job.doc = id(created.document.document_id)
        await save(job)
      }
      while (job.next < blocks.length) {
        const start = job.next
        const token = job.tokens[Math.floor(start / 50)]
        await call(
          '/docx/v1/documents/' +
            job.doc +
            '/blocks/' +
            job.doc +
            '/children?client_token=' +
            token,
          { children: blocks.slice(start, start + 50), index: -1 },
        )
        job.next += Math.min(50, blocks.length - start)
        await save(job)
      }
      if (!job.link) {
        job.link = req.link || 'https://www.feishu.cn/docx/' + job.doc
        if (!req.link) {
          try {
            const meta = await call('/drive/v1/metas/batch_query', {
              request_docs: [{ doc_token: job.doc, doc_type: 'docx' }],
              with_url: true,
            })
            const link = meta.metas?.[0]?.url
            if (link) job.link = webLink(link, ['feishu.cn']).href
          } catch {
            /* Document creation also works without a Drive metadata scope. */
          }
        }
        await save(job)
      }
      return { key: job.doc, link: job.link }
    }
    const result = writeDocument().finally(() => pending.delete(key))
    pending.set(key, result)
    return result
  }
  return publish
}

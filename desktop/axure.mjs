import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { createReadStream, constants } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from 'node:fs/promises'
import { webLink } from './connector-http.mjs'

const cloudHosts = ['axshare.com', 'axure.cloud', 'axure.com']
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.xml': 'text/xml',
  '.txt': 'text/plain',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
}
function inside(root, file) {
  const relative = path.relative(root, file)
  return (
    !!relative &&
    !relative.startsWith('..' + path.sep) &&
    relative !== '..' &&
    !path.isAbsolute(relative)
  )
}
export async function archiveRp(folder, file) {
  if (
    path.extname(file).toLowerCase() !== '.rp' ||
    !(await lstat(file)).isFile() ||
    (await stat(file)).size > 256 * 1024 * 1024
  )
    throw new Error('请选择 256 MB 以内的 Axure RP 源文件。')
  const sources = path.join(folder, 'sources')
  await mkdir(sources, { recursive: true })
  const staged = path.join(sources, randomUUID() + '.tmp')
  try {
    await copyFile(file, staged, constants.COPYFILE_EXCL)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(staged)) hash.update(chunk)
    const key = hash.digest('hex'),
      dir = path.join(sources, key)
    await mkdir(dir, { recursive: true })
    const target = path.join(dir, 'original.rp')
    try {
      await stat(target)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      await rename(staged, target)
    }
    return { key, name: path.basename(file) }
  } finally {
    await rm(staged, { force: true })
  }
}
export async function archiveHtml(folder, selected) {
  const root = await realpath(selected)
  if (root === folder || inside(root, folder)) throw new Error('请选择单独导出的原型目录。')
  const names = await readdir(root)
  const entry = ['index.html', 'start.html', 'index.htm']
    .map((n) => names.find((f) => f.toLowerCase() === n))
    .find(Boolean)
  if (!entry) throw new Error('请选择 Axure 导出目录，其中应包含 index.html 或 start.html。')
  const target = await mkdtemp(path.join(folder, 'import-'))
  const key = randomUUID()
  let size = 0,
    count = 0
  async function copy(dir, dest) {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue
      const from = path.join(dir, item.name),
        to = path.join(dest, item.name)
      if (item.isDirectory()) {
        await mkdir(to)
        await copy(from, to)
        continue
      }
      if (!item.isFile() || !Object.hasOwn(mime, path.extname(item.name).toLowerCase())) continue
      if (!inside(root, await realpath(from))) throw new Error('原型资源路径无效。')
      size += (await stat(from)).size
      if (size > 512 * 1024 * 1024 || ++count > 30000)
        throw new Error('原型目录超过 512 MB 或 30000 个资源。')
      await copyFile(from, to)
    }
  }
  try {
    await copy(root, target)
    await stat(path.join(target, entry))
    await rename(target, path.join(folder, key))
  } catch (e) {
    if (path.dirname(target) === folder) await rm(target, { recursive: true, force: true })
    throw e
  }
  return { key, entry, name: path.basename(root) }
}
export function createAxure({ folder, dialog, shell, BrowserWindow, session, parent }) {
  async function choose(kind) {
    const source = kind === 'rp'
    if (!source && kind !== 'html') throw new Error('请选择 Axure 源文件或 HTML 目录。')
    const { canceled, filePaths } = await dialog.showOpenDialog(
      parent(),
      source
        ? {
            title: '导入 Axure 源文件',
            properties: ['openFile'],
            filters: [{ name: 'Axure RP', extensions: ['rp'] }],
          }
        : { title: '选择 Axure 生成的 HTML 目录', properties: ['openDirectory'] },
    )
    if (canceled || !filePaths[0]) return null
    return source ? archiveRp(folder, filePaths[0]) : archiveHtml(folder, filePaths[0])
  }
  async function source(key, name) {
    if (
      !/^[a-f0-9]{64}$/.test(key) ||
      typeof name !== 'string' ||
      path.basename(name) !== name ||
      /[<>:"|?*\\/]/.test(name) ||
      !/\.rp$/i.test(name)
    )
      throw new Error('源文件名称无效。')
    const dir = path.join(folder, 'sources', key)
    const work = path.join(dir, 'working')
    await mkdir(work, { recursive: true })
    const file = path.join(work, name)
    await copyFile(path.join(dir, 'original.rp'), file, constants.COPYFILE_EXCL).catch((e) => {
      if (e.code !== 'EEXIST') throw e
    })
    if (await shell.openPath(file)) throw new Error('请先安装 Axure RP 并将其关联到 .rp 文件。')
  }
  async function preview(ref) {
    const local = !!ref.key
    let target
    const isolated = session.fromPartition('axure-' + randomUUID())
    const allowedCloud = (value) => {
      try {
        webLink(value, cloudHosts)
        return true
      } catch {
        return false
      }
    }
    if (local) {
      if (!/^[a-f0-9-]{36}$/.test(ref.key) || !/^(?:start|index)\.html?$/i.test(ref.entry))
        throw new Error('原型目录无效。')
      const root = await realpath(path.join(folder, ref.key))
      target = 'pmprototype://' + ref.key + '/' + ref.entry
      isolated.protocol.handle('pmprototype', async (req) => {
        try {
          const url = new URL(req.url)
          const file = path.resolve(root, '.' + decodeURIComponent(url.pathname))
          const type = mime[path.extname(file).toLowerCase()]
          if (
            req.method !== 'GET' ||
            url.host !== ref.key ||
            !type ||
            !inside(root, file) ||
            !inside(root, await realpath(file))
          )
            return new Response(null, { status: 403 })
          return new Response(await readFile(file), {
            headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' },
          })
        } catch {
          return new Response(null, { status: 404 })
        }
      })
    } else target = webLink(ref.link, cloudHosts).href
    isolated.setPermissionRequestHandler((_c, _p, cb) => cb(false))
    isolated.setPermissionCheckHandler(() => false)
    isolated.on('will-download', (event) => event.preventDefault())
    isolated.webRequest.onBeforeRequest((details, respond) => {
      const value = details.url
      let allow = /^(data:|blob:|about:)/.test(value)
      if (local) allow ||= value.startsWith('pmprototype://' + ref.key + '/')
      else if (details.resourceType === 'mainFrame') allow ||= allowedCloud(value)
      else {
        try {
          webLink(value, [...cloudHosts, 'cloudfront.net', 'amazonaws.com', 'axureusercontent.com'])
          allow = true
        } catch {
          /* unrelated domain */
        }
      }
      respond({ cancel: !allow })
    })
    const child = new BrowserWindow({
      parent: parent(),
      width: 1100,
      height: 780,
      title: 'Axure · 原型预览',
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        session: isolated,
        nodeIntegration: false,
        sandbox: true,
        contextIsolation: true,
        webviewTag: false,
      },
    })
    child.webContents.setWindowOpenHandler(({ url }) => {
      if (
        (local && url.startsWith('pmprototype://' + ref.key + '/')) ||
        (!local && allowedCloud(url))
      )
        void child.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    child.on('closed', () => {
      if (local) isolated.protocol.unhandle('pmprototype')
      void isolated.clearStorageData().catch(() => {})
    })
    try {
      await child.loadURL(target)
      child.show()
    } catch {
      child.destroy()
      throw new Error('无法打开原型，请检查发布链接或重新导入 HTML 目录。')
    }
  }
  return { choose, source, preview }
}

import {
  clipboard,
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  screen,
  session,
  shell,
} from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, statfs, writeFile } from 'node:fs/promises'
import { discoverModels, readCatalog, serviceResult, serviceURL } from './service.mjs'
import { endpointFor, providers } from '../shared/providers.mjs'
import { createVault } from './vault.mjs'
import { createConnectors } from './connectors.mjs'
import { createAxure } from './axure.mjs'
import { readAxureSitemap, axureTools } from './axure-sitemap.mjs'
import { figmaTools } from './mcp.mjs'
import { createFlowRuntime } from './flow-runtime.mjs'
import { officePdf } from './office-pdf.mjs'
import { openStore } from './store.mjs'
import { cancelAll, cancelRun, detectRunners, runModel } from './runners.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(here, '../dist')
const origin = 'pmflow://app'
protocol.registerSchemesAsPrivileged([
  { scheme: 'pmprototype', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  {
    scheme: 'pmflow',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])
app.setName('PMFlow')
if (process.platform === 'win32') app.setAppUserModelId('cn.pmflow.desktop')
let win, store, flows
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  app
    .whenReady()
    .then(async () => {
      const base = app.getPath('userData')
      const assets = path.join(base, 'assets'),
        scratch = path.join(base, 'runs')
      const secrets = path.join(base, 'credentials')
      const links = path.join(base, 'connections'),
        designs = path.join(links, 'images'),
        prototypes = path.join(links, 'axure')
      const credentials = path.join(links, 'credentials'),
        publications = path.join(links, 'publications')
      await Promise.all(
        [assets, scratch, secrets, designs, prototypes, credentials, publications].map((dir) =>
          mkdir(dir, { recursive: true }),
        ),
      )
      const vault = createVault(secrets)
      const connectors = createConnectors({
        vault: createVault(credentials, (key) => key),
        files: designs,
        jobs: publications,
      })
      const axure = createAxure({
        folder: prototypes,
        dialog,
        shell,
        BrowserWindow,
        session,
        parent: () => win,
      })
      store = openStore(path.join(base, 'pmflow.sqlite'))
      protocol.handle('pmflow', async (req) => {
        const url = new URL(req.url)
        if (url.host !== 'app' || req.method !== 'GET') return new Response(null, { status: 403 })
        const name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
        const picture = /^design-image\/([a-f0-9]{64})\.png$/.exec(name)
        if (picture) {
          try {
            return new Response(await readFile(path.join(designs, picture[1] + '.png')), {
              headers: { 'Content-Type': 'image/png' },
            })
          } catch {
            return new Response(null, { status: 404 })
          }
        }
        const file = path.resolve(dist, name)
        if (!file.startsWith(dist + path.sep)) return new Response(null, { status: 403 })
        const mime = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css',
          '.js': 'text/javascript',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.ico': 'image/x-icon',
          '.woff2': 'font/woff2',
        }
        try {
          return new Response(await readFile(file), {
            headers: { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' },
          })
        } catch {
          return new Response(null, { status: 404 })
        }
      })
      if (process.platform === 'darwin') {
        Menu.setApplicationMenu(
          Menu.buildFromTemplate([
            { role: 'appMenu' },
            { role: 'fileMenu' },
            { role: 'editMenu' },
            { role: 'windowMenu' },
          ]),
        )
      } else {
        Menu.setApplicationMenu(null)
      }
      session.defaultSession.setPermissionRequestHandler((_c, _p, done) => done(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*', 'file://*/*', 'ws://*/*', 'wss://*/*'] },
        (_request, respond) => respond({ cancel: true }),
      )
      async function exportTo(name, save) {
        const target = await dialog.showSaveDialog(win, {
          defaultPath: path.basename(name).replace(/[<>:"|?*]/g, '-'),
          title: '导出工作成果',
        })
        if (target.canceled || !target.filePath) return false
        await save(target.filePath)
        return true
      }
      const runDetailed = async (request) => {
        const owner = win?.webContents
        let pending = '',
          length = 0,
          timer
        function flush() {
          timer = undefined
          if (pending && owner && !owner.isDestroyed() && owner.getURL().startsWith(origin + '/'))
            owner.send('pmflow:replyText', request.id, pending)
          pending = ''
        }
        const onText = request.messages
          ? (text) => {
              const part = text.slice(0, 90000 - length)
              if (!part) return
              pending += part
              length += part.length
              timer ??= setTimeout(flush, 32)
            }
          : undefined
        try {
          return await runModel(
            request,
            scratch,
            async (r, signal) => {
              const endpoint = serviceURL(endpointFor(r.runner, r.endpoint))
              const key = await vault.read(endpoint)
              if (providers[r.runner]?.needsKey && !key)
                throw new Error(
                  '请先在「模型与推理」为 ' + providers[r.runner].name + ' 保存 API 密钥。',
                )
              return serviceResult(endpoint, key, r, signal, onText)
            },
            onText,
          )
        } finally {
          clearTimeout(timer)
          flush()
        }
      }
      flows = createFlowRuntime({
        dbFile: path.join(base, 'flow-runtime.sqlite'),
        folder: path.join(base, 'flow-assets'),
        workspace: () => store.load().data,
        invokeModel: runDetailed,
        cancelModel: cancelRun,
        connectors,
        changed: (spaceId) => {
          if (
            win &&
            !win.webContents.isDestroyed() &&
            win.webContents.getURL().startsWith(origin + '/')
          )
            win.webContents.send('pmflow:flowChanged', spaceId)
        },
      })
      const methods = {
        flowList: flows.list,
        flowUsage: flows.usage,
        flowDetect: async () => {
          const [figma, axure] = await Promise.allSettled([figmaTools(), axureTools()])
          return [figma, axure].map((r, i) => ({
            name: i ? 'Axure RP' : 'Figma 桌面端',
            tools: r.status === 'fulfilled' ? r.value : [],
            error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : undefined,
          }))
        },
        flowCreate: flows.create,
        flowControl: flows.control,
        flowPreview: flows.preview,
        flowReview: flows.review,
        flowPairFigma: flows.pair,
        flowPluginFolder: async (useAssignedId = false) => {
          const template = path.join(here, 'figma-plugin')
          let folder = template
          if (useAssignedId) {
            const selected = await dialog.showOpenDialog(win, {
              title: '选择 Figma 为你的开发插件生成的 manifest.json',
              properties: ['openFile'],
              filters: [{ name: 'Figma 插件清单', extensions: ['json'] }],
            })
            if (selected.canceled || !selected.filePaths.length) return
            if ((await stat(selected.filePaths[0])).size > 100000) throw new Error('插件清单过大。')
            const { id } = JSON.parse(await readFile(selected.filePaths[0], 'utf8'))
            if (typeof id !== 'string' || !/^\d{1,30}$/.test(id))
              throw new Error('请使用 Figma「Create new plugin」生成的清单。')
            folder = path.join(base, 'flow-plugins', id)
            await mkdir(folder, { recursive: true })
            for (const name of ['code.js', 'ui.html'])
              await copyFile(path.join(template, name), path.join(folder, name))
            const manifest = JSON.parse(
              await readFile(path.join(template, 'manifest.json'), 'utf8'),
            )
            await writeFile(
              path.join(folder, 'manifest.json'),
              JSON.stringify({ ...manifest, id }, null, 2),
            )
          }
          const error = await shell.openPath(folder)
          if (error) throw new Error(error)
        },
        flowExport: async (spaceId, job, kind, open = false) => {
          const { bytes, name } = await flows.file(spaceId, job, kind)
          return exportTo(name, async (target) => {
            await writeFile(target, bytes)
            if (
              open &&
              ['.docx', '.pptx', '.xlsx', '.xmind'].includes(path.extname(target).toLowerCase()) &&
              path.extname(target).toLowerCase() === path.extname(name)
            ) {
              const error = await shell.openPath(target)
              if (error) throw new Error('文件已导出。系统打开失败：' + error)
            }
          })
        },
        flowOfficePDF: async (spaceId, job, kind) => {
          const { bytes, name } = await flows.file(spaceId, job, kind)
          const ext = path.extname(name)
          return exportTo(path.basename(name, ext) + '.pdf', async (target) =>
            writeFile(target, await officePdf(scratch, ext, bytes)),
          )
        },
        ...connectors,
        axureImport: axure.choose,
        axurePreview: axure.preview,
        axureOpen: axure.source,
        axureSitemap: () => readAxureSitemap(),
        storageInfo: async () => {
          const fs = await statfs(base)
          return { total: fs.blocks * fs.bsize, used: (fs.blocks - fs.bfree) * fs.bsize }
        },
        copyText: (text) => {
          if (typeof text === 'string') return clipboard.writeText(text)
        },
        load: () => store.load(),
        save: (rev, data) => store.save(rev, data),
        search: (spaceId, term) => [...store.search(spaceId, term), ...flows.search(spaceId, term)],
        importFile: async () => {
          const selected = await dialog.showOpenDialog(win, {
            title: '导入原始资料',
            properties: ['openFile'],
            filters: [{ name: '文本资料', extensions: ['txt', 'md', 'csv', 'json'] }],
          })
          if (selected.canceled || !selected.filePaths.length) return null
          const file = selected.filePaths[0]
          if ((await stat(file)).size > 3 * 1024 * 1024)
            throw new Error('请选择小于 3 MB 的文本文件。')
          const bytes = await readFile(file)
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          const key = createHash('sha256').update(bytes).digest('hex')
          await writeFile(path.join(assets, key), bytes)
          return { name: path.basename(file), key, text }
        },
        exportPDF: (name, html) =>
          exportTo(name, async (target) => {
            const print = new BrowserWindow({
              show: false,
              webPreferences: {
                javascript: false,
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
              },
            })
            try {
              await print.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
              const pdf = await print.webContents.printToPDF({
                printBackground: true,
                preferCSSPageSize: true,
                pageSize: 'A4',
              })
              await writeFile(target, pdf)
            } finally {
              print.destroy()
            }
          }),
        exportFile: (name, body) => exportTo(name, (file) => writeFile(file, body, 'utf8')),
        exportOriginal: (key, name) => {
          if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('原始文件无效。')
          return exportTo(name, (target) => copyFile(path.join(assets, key), target))
        },
        detect: () => detectRunners((url) => vault.read(url)),
        saveServiceKey: (url, key) => vault.save(url, key),
        serviceModels: async (url, key) => discoverModels(url, key || (await vault.read(url))),
        modelCatalog: async (runner, url, key) => {
          const endpoint = serviceURL(endpointFor(runner, url))
          return readCatalog(runner, endpoint, key || (await vault.read(endpoint)))
        },
        runDetailed,
        run: async (request) => {
          const { text } = await runDetailed(request)
          if (!text) throw new Error('模型未返回文本草案。')
          return text
        },
        cancel: cancelRun,
      }
      for (const [name, fn] of Object.entries(methods))
        ipcMain.handle('pmflow:' + name, (event, ...args) => {
          if (
            !win ||
            event.sender !== win.webContents ||
            event.senderFrame !== win.webContents.mainFrame ||
            !event.senderFrame.url.startsWith(origin + '/')
          )
            throw new Error('无效的工作台请求。')
          return fn(...args)
        })
      function createWindow() {
        const area = screen.getPrimaryDisplay().workAreaSize
        win = new BrowserWindow({
          width: Math.min(1672, area.width),
          height: Math.min(941, area.height),
          minWidth: 780,
          minHeight: 580,
          title: 'PMFlow',
          backgroundColor: '#fafaff',
          show: false,
          icon: path.join(dist, process.platform === 'win32' ? 'PMFlow.ico' : 'icon.png'),
          ...(process.platform === 'win32' && {
            titleBarStyle: 'hidden',
            titleBarOverlay: { color: '#00000000', symbolColor: '#363b53', height: 54 },
          }),
          webPreferences: {
            preload: path.join(here, 'preload.cjs'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webviewTag: false,
          },
        })
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        win.webContents.on('will-frame-navigate', (event) => {
          if (
            event.url !== origin + '/index.html' &&
            !(event.url === 'about:srcdoc' && !event.isMainFrame)
          )
            event.preventDefault()
        })
        win.once('ready-to-show', () => win?.show())
        win.on('closed', () => {
          win = null
          cancelAll()
        })
        win.loadURL(origin + '/index.html')
      }
      createWindow()
      app.on('activate', () => {
        if (!win) createWindow()
      })
    })
    .catch((error) => {
      dialog.showErrorBox('PMFlow 无法启动', error.message)
      app.quit()
    })
}
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
app.on('before-quit', () => {
  flows?.close()
  flows = null
  cancelAll()
  store?.close()
  store = null
})

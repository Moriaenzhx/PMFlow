import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
export function createFigmaBridge(port = 49136) {
  const grants = new Map()
  let server, listening
  function revoke(key) {
    for (const [code, g] of grants) if (g.key === key || g.until <= Date.now()) grants.delete(code)
  }
  async function handle(req, res) {
    const origin = req.headers.origin
    if (
      req.headers.host !== '127.0.0.1:' + server.address()?.port ||
      (origin && !['null', 'https://www.figma.com', 'https://figma.com'].includes(origin))
    ) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Access-Control-Allow-Origin', origin || 'null')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    if (
      req.method !== 'POST' ||
      !['/design', '/receipt'].includes(req.url) ||
      !req.headers['content-type']?.startsWith('application/json')
    ) {
      res.writeHead(404).end()
      return
    }
    try {
      let raw = ''
      for await (const part of req) {
        raw += part
        if (raw.length > 8192) throw new Error('数据过长。')
      }
      const { code, nodeId, fileKey, fileName } = JSON.parse(raw)
      const grant = grants.get(code)
      if (!grant || grant.until <= Date.now() || !grant.valid())
        throw new Error('配对码已失效，请回到 PMFlow 重新获取。')
      let result = grant.design
      if (req.url === '/receipt') {
        if (
          typeof nodeId !== 'string' ||
          !/^\d+:\d+$/.test(nodeId) ||
          typeof fileName !== 'string' ||
          fileName.length > 240
        )
          throw new Error('画布节点无效。')
        const link =
          typeof fileKey === 'string' && /^[a-zA-Z0-9]{2,100}$/.test(fileKey)
            ? 'https://www.figma.com/design/' + fileKey + '/?node-id=' + nodeId.replace(':', '-')
            : ''
        grant.accept({ nodeId, fileName, link })
        grants.delete(code)
        result = { ok: true }
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(result))
    } catch (e) {
      res
        .writeHead(400, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: e.message }))
    }
  }
  return {
    get endpoint() {
      return 'http://127.0.0.1:' + server?.address()?.port
    },
    async pair(key, design, accept, valid = () => true) {
      if (!listening) {
        server = createServer((req, res) => void handle(req, res).catch(() => res.destroy()))
        server.requestTimeout = 6000
        listening = new Promise((ok, fail) => {
          server.once('error', fail)
          server.listen(port, '127.0.0.1', ok)
        })
      }
      try {
        await listening
      } catch {
        listening = undefined
        throw new Error('Figma 插件连接端口 49136 已被占用。请关闭其他 PMFlow 测试实例后重试。')
      }
      revoke(key)
      if (!valid()) throw new Error('此步骤已停止等待画布。')
      const code = randomBytes(8).toString('hex').toUpperCase()
      grants.set(code, { key, design, accept, valid, until: Date.now() + 15 * 60000 })
      return code
    },
    revoke,
    close() {
      grants.clear()
      server?.close()
      server?.closeAllConnections()
    },
  }
}

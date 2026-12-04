import { readFile } from 'node:fs/promises'
import os from 'node:os'
import { withMcp, mcpText } from './mcp.mjs'
import path from 'node:path'

async function localEndpoint() {
  const dir =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA
      : path.join(os.homedir(), '.local', 'share')
  let value = 'http://127.0.0.1:41414/mcp'
  if (dir) {
    try {
      value =
        JSON.parse(await readFile(path.join(dir, 'Axure', 'mcp-server.json'), 'utf8')).url || value
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error('无法读取 Axure RP 的本机服务配置。')
    }
  }
  const url = new URL(value)
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/mcp' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('Axure RP 服务必须位于本机。')
  return url.href
}
export async function axureTools() {
  return withMcp(await localEndpoint(), { name: 'Axure RP', server: /axure/i }, async ({ tools }) =>
    tools.map((t) => t.name),
  )
}
export async function readAxureSitemap(fetcher = fetch, endpoint, signal) {
  const url = endpoint || (await localEndpoint())
  return withMcp(
    url,
    {
      name: 'Axure RP',
      server: /axure/i,
      fetcher,
      signal,
      connectionError: '未连接到 Axure RP。请打开源文件并在「文件 → MCP Settings」启用本机服务。',
    },
    async ({ tools, call }) => {
      const tool = tools.find((t) => {
        const name = t.name.replace(/[^a-z]/gi, '').toLowerCase()
        return (
          /sitemap|listpages|pagetree|pagestructure|projectstructure/.test(name) &&
          !/create|update|delete|set|write/.test(name) &&
          t.annotations?.readOnlyHint !== false &&
          !(t.inputSchema?.required || []).some(
            (k) => t.inputSchema?.properties?.[k]?.default == null,
          )
        )
      })
      if (!tool)
        throw new Error('此版本的 Axure RP 未提供可读取当前文件的页面目录工具，请使用 HTML 预览。')
      const args = Object.fromEntries(
        (tool.inputSchema?.required || []).map((k) => [k, tool.inputSchema.properties[k].default]),
      )
      return { text: mcpText(await call(tool.name, args)), at: new Date().toISOString() }
    },
  )
}

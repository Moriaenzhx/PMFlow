import { stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { digest, id, jiraSite, transport } from './connector-http.mjs'
import { readFigma } from './figma.mjs'
import { feishuClient, publisher } from './feishu.mjs'
import { readJira, readProject, syncState } from './project-tools.mjs'

const providers = ['figma', 'feishu', 'project', 'jira']
const allowed = {
  figma: [],
  feishu: ['appId'],
  project: ['appId', 'userKey'],
  jira: ['site', 'email', 'cloudId'],
}
function providerKey(space, provider) {
  if (!providers.includes(provider)) throw new Error('连接器类型无效。')
  return id(space, '产品空间') + '/' + provider
}
export function createConnectors({
  vault,
  files,
  jobs,
  fetcher = (...args) => globalThis.fetch(...args),
}) {
  const request = transport(fetcher),
    tokens = new Map(),
    publish = publisher(jobs)
  const read = async (space, p) => JSON.parse((await vault.read(providerKey(space, p))) || 'null')
  async function status(space) {
    const list = {}
    await Promise.all(
      providers.map(async (provider) => {
        const data = await read(space, provider)
        if (data) {
          const { secret, ...meta } = data
          list[provider] = meta
        }
      }),
    )
    return list
  }
  async function save(space, provider, input) {
    const key = providerKey(space, provider)
    if (input === null) {
      tokens.delete(key)
      await vault.save(key, '')
      return
    }
    const old = await read(space, provider)
    const config = {}
    for (const field of allowed[provider]) {
      const value = String(input[field] || '').trim()
      if (field !== 'cloudId' && !value) throw new Error('请填写完整的连接信息。')
      config[field] = field === 'site' ? jiraSite(value) : value
    }
    const same = old && allowed[provider].every((k) => old[k] === config[k])
    const secret = input.secret?.trim() || (same && old.secret)
    if (!secret || typeof secret !== 'string' || secret.length > 6000)
      throw new Error('请填写此连接的凭据。')
    await vault.save(key, JSON.stringify({ ...config, secret }))
    tokens.delete(key)
  }
  async function credentials(space, provider) {
    const data = await read(space, provider)
    if (!data) throw new Error('请先到「连接器中心」配置此平台的凭据。')
    return data
  }
  async function headers(space, provider, auth) {
    const key = providerKey(space, provider),
      fingerprint = digest(JSON.stringify(auth))
    let cached = tokens.get(key)
    if (!cached || cached.until < Date.now() || cached.fingerprint !== fingerprint) {
      const isProject = provider === 'project'
      const result = isProject
        ? await request(
            'https://project.feishu.cn/open_api/authen/plugin_token',
            {},
            { plugin_id: auth.appId, plugin_secret: auth.secret, type: 0 },
          )
        : await request(
            'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
            {},
            { app_id: auth.appId, app_secret: auth.secret },
          )
      const token = isProject ? result.data?.token : result.tenant_access_token
      if (!token) throw new Error('平台未返回授权令牌，请核对应用凭据。')
      cached = {
        token,
        fingerprint,
        until:
          Date.now() +
          Math.max(1, Number((isProject ? result.data.expire_time : result.expire) || 3600) - 60) *
            1000,
      }
      tokens.set(key, cached)
    }
    return provider === 'project'
      ? { 'X-PLUGIN-TOKEN': cached.token, 'X-USER-KEY': auth.userKey }
      : { Authorization: 'Bearer ' + cached.token }
  }
  async function feishu(space) {
    const auth = await credentials(space, 'feishu')
    return feishuClient(request, await headers(space, 'feishu', auth))
  }
  async function task(space, ref, expected, target) {
    const get = async () => {
      if (ref.provider === 'bitable') return (await feishu(space)).tableTask(ref)
      if (ref.provider === 'jira') return readJira(request, await credentials(space, 'jira'), ref)
      if (ref.provider === 'project')
        return readProject(
          request,
          await headers(space, 'project', await credentials(space, 'project')),
          ref,
        )
      throw new Error('请选择任务平台。')
    }
    return syncState(get, expected, target)
  }
  return {
    connectorStatus: status,
    connectorSave: save,
    async connectorFigma(space, link, selected, previous) {
      const { secret } = await credentials(space, 'figma')
      if (previous?.image && /^[a-f0-9]{64}$/.test(previous.image)) {
        try {
          await stat(path.join(files, previous.image + '.png'))
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
          previous = { ...previous, image: '' }
        }
      }
      return readFigma({
        token: secret,
        link,
        selected,
        previous,
        request,
        fetcher,
        saveImage: async (buffer) => {
          const key = digest(buffer)
          await writeFile(path.join(files, key + '.png'), buffer)
          return key
        },
      })
    },
    async connectorDocument(space, link) {
      return (await feishu(space)).document(link)
    },
    async connectorPublish(space, req) {
      const auth = await credentials(space, 'feishu')
      return publish((await feishu(space)).call, space + '/' + auth.appId, req)
    },
    async connectorTable(space, opts) {
      return (await feishu(space)).records(opts)
    },
    connectorTask: task,
  }
}

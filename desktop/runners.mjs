import { spawn } from 'node:child_process'
import { access, mkdtemp, readdir, readFile, rmdir, stat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

import { endpointFor, providers } from '../shared/providers.mjs'
import { modelInput } from '../shared/conversation.mjs'
import { codexTextEvents } from './model-stream.mjs'
import { readCatalog, reportedCost, tokenUsage } from './service.mjs'

const jobs = new Map()
let storeCodex
async function windowsCodex() {
  if (!storeCodex)
    storeCodex = (async () => {
      const shell = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      )
      const result = await execute({ file: shell, prefix: [] }, [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation',
      ])
      const dir = result.stdout.trim()
      if (!path.isAbsolute(dir)) return
      const file = path.join(dir, 'app', 'resources', 'codex.exe')
      await access(file)
      return { file, prefix: [] }
    })().catch(() => undefined)
  const found = await storeCodex
  if (!found) storeCodex = undefined
  return found
}
async function executable(name) {
  if (!['codex', 'claude', 'ollama', 'lms'].includes(name)) throw new Error('未知运行器。')
  const win = process.platform === 'win32'
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(os.homedir(), '.local', 'bin'),
    ...(name === 'lms' ? [path.join(os.homedir(), '.lmstudio', 'bin')] : []),
    ...(process.platform === 'darwin'
      ? [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          ...(name === 'codex' ? ['/Applications/Codex.app/Contents/Resources'] : []),
        ]
      : []),
    ...(win && name === 'ollama' && process.env.LOCALAPPDATA
      ? [path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama')]
      : []),
    ...(win && process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : []),
  ].filter((x) => x && path.isAbsolute(x))
  for (const dir of dirs) {
    const binary = path.join(dir, name + (win ? '.exe' : ''))
    try {
      await access(binary)
      return { file: binary, prefix: [] }
    } catch {}
    if (!win || !['codex', 'claude'].includes(name)) continue
    const entry = path.join(
      dir,
      'node_modules',
      ...(name === 'codex'
        ? ['@openai', 'codex', 'bin', 'codex.js']
        : ['@anthropic-ai', 'claude-code', 'cli.js']),
    )
    try {
      await access(entry)
      return { file: 'node.exe', prefix: [entry] }
    } catch {}
  }
  if (win && name === 'codex') {
    const found = await windowsCodex()
    if (found) return found
  }
  throw new Error('未检测到 ' + name + '，请安装运行器并将其加入 PATH。')
}
function execute(exec, args, { cwd, input = '', timeout = 8000, signal, onOutput } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(exec.file, [...exec.prefix, ...args], {
      cwd,
      windowsHide: true,
      shell: false,
      signal,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = '',
      stderr = '',
      failure = ''
    const timer = setTimeout(() => {
      failure = '运行器响应超时。'
      proc.kill()
    }, timeout)
    proc.stdout.setEncoding('utf8')
    proc.stderr.setEncoding('utf8')
    proc.stdout.on('data', (s) => {
      stdout += s
      if (stdout.length > 2_000_000) {
        failure = '运行结果超过大小限制。'
        proc.kill()
      } else onOutput?.(s)
    })
    proc.stderr.on('data', (s) => {
      stderr = (stderr + s).slice(-16000)
    })
    proc.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(error.name === 'AbortError' ? '执行已取消。' : error.message))
    })
    proc.on('close', (code) => {
      clearTimeout(timer)
      if (failure) reject(new Error(failure))
      else resolve({ code, stdout, stderr })
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(input, 'utf8')
  })
}
async function codexCatalog(cmd) {
  let rows
  try {
    const file = path.join(
      process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
      'models_cache.json',
    )
    if ((await stat(file)).size < 12_000_000) rows = JSON.parse(await readFile(file, 'utf8')).models
  } catch {}
  if (!Array.isArray(rows) || !rows.length) {
    const raw = await execute(cmd, ['debug', 'models', '--bundled'])
    if (raw.code === 0) {
      const data = JSON.parse(raw.stdout)
      rows = Array.isArray(data) ? data : data.models
    }
  }
  const levels = Object.create(null),
    models = []
  for (const row of (rows || []).slice(0, 250)) {
    const name = row.slug || row.id
    if (typeof name !== 'string' || row.visibility === 'hide') continue
    models.push(name)
    if (Array.isArray(row.supported_reasoning_levels))
      levels[name] = row.supported_reasoning_levels.map((v) => v.effort)
  }
  return { models, levels }
}
async function ollamaFiles() {
  const root = path.join(
    process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models'),
    'manifests',
  )
  const result = []
  const dirs = async (folder) =>
    (await readdir(folder, { withFileTypes: true })).filter((v) => v.isDirectory())
  for (const registry of await dirs(root)) {
    const registryPath = path.join(root, registry.name)
    for (const owner of await dirs(registryPath)) {
      const ownerPath = path.join(registryPath, owner.name)
      for (const model of await dirs(ownerPath)) {
        const files = await readdir(path.join(ownerPath, model.name), { withFileTypes: true })
        for (const file of files)
          if (file.isFile()) {
            result.push(
              (registry.name === 'registry.ollama.ai' ? '' : registry.name + '/') +
                (owner.name === 'library' ? '' : owner.name + '/') +
                model.name +
                ':' +
                file.name,
            )
            if (result.length >= 500) return result
          }
      }
    }
  }
  return result
}
async function inspectRuntime(id, readKey) {
  const info = { id, installed: false, ready: false, version: '', auth: '未检测到', models: [] }
  if (id === 'ollama' || id === 'lmstudio') {
    try {
      const endpoint = endpointFor(id)
      const catalog = await readCatalog(
        id,
        endpoint,
        await readKey(endpoint),
        AbortSignal.timeout(3500),
      )
      return {
        ...info,
        ...catalog,
        installed: true,
        ready: true,
        auth: '服务已连接',
        version: endpointFor(id),
      }
    } catch (error) {
      if ([401, 403].includes(error.status))
        return { ...info, installed: true, auth: '服务需要密钥', version: endpointFor(id) }
    }
    try {
      const cmd = await executable(id === 'ollama' ? 'ollama' : 'lms')
      info.installed = true
      if (id === 'lmstudio') {
        const ls = await execute(cmd, ['ls', '--llm', '--json'], { timeout: 3500 })
        if (ls.code === 0) {
          const rows = JSON.parse(ls.stdout)
          info.models = (Array.isArray(rows) ? rows : rows.models || [])
            .map((v) => v.modelKey || v.identifier || v.path)
            .filter((n) => typeof n === 'string')
            .slice(0, 500)
        }
      }
    } catch {}
    if (id === 'ollama') info.models = await ollamaFiles().catch(() => [])
    if (info.installed || info.models.length) info.auth = '服务未启动'
    return info
  }
  try {
    const cmd = await executable(id)
    const version = await execute(cmd, ['--version'])
    if (version.code !== 0) return info
    Object.assign(info, {
      installed: true,
      ready: true,
      version: version.stdout.trim().slice(0, 120),
      auth: '已检测到',
    })
    if (id === 'codex') Object.assign(info, await codexCatalog(cmd).catch(() => ({ models: [] })))
    else info.models = ['sonnet', 'opus', 'haiku']
    const auth = await execute(cmd, id === 'codex' ? ['login', 'status'] : ['auth', 'status'], {
      timeout: 3500,
    })
    if (id === 'codex') {
      if (/not logged in/i.test(auth.stdout + auth.stderr)) info.auth = '未登录'
      else if (auth.code === 0 && /logged in/i.test(auth.stdout + auth.stderr)) info.auth = '已登录'
    } else {
      const state = JSON.parse(auth.stdout)
      if (typeof state.loggedIn === 'boolean') info.auth = state.loggedIn ? '已登录' : '未登录'
    }
    if (info.auth === '未登录') info.ready = false
  } catch {}
  return info
}
export async function detectRunners(readKey = async () => '') {
  return Promise.all(['codex', 'claude', 'ollama', 'lmstudio'].map((id) => inspectRuntime(id, readKey)))
}
export function runnerArgs(runner, model, effort) {
  if (model && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,140}$/.test(model))
    throw new Error('模型标识格式无效。')
  if (
    !(
      runner === 'codex'
        ? ['default', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
        : ['default', 'low', 'medium', 'high', 'max']
    ).includes(effort)
  )
    throw new Error('无效的推理强度。')
  if (runner === 'claude')
    return [
      '-p',
      '--tools',
      '',
      '--strict-mcp-config',
      '--disallowedTools',
      'mcp__*',
      '--setting-sources',
      '',
      '--no-session-persistence',
      '--output-format',
      'json',
      ...(model ? ['--model', model] : []),
      ...(effort === 'default' ? [] : ['--effort', effort]),
    ]
  if (runner !== 'codex') throw new Error('未知运行器。')
  return [
    'exec',
    '--skip-git-repo-check',
    '--ignore-user-config',
    '--ephemeral',
    '--json',
    ...(process.platform === 'win32'
      ? ['-c', 'features.prefer_mxc=true', '-c', 'windows.sandbox="elevated"']
      : []),
    '-c',
    'approval_policy="never"',
    '-c',
    'default_permissions="pmflow"',
    '-c',
    'permissions.pmflow.filesystem={":workspace_roots"="read",":minimal"="read"}',
    '-c',
    'permissions.pmflow.network.enabled=false',
    '-c',
    'web_search="disabled"',
    '-c',
    'features.apps=false',
    '-c',
    'features.shell_tool=false',
    '-c',
    'features.unified_exec=false',
    '-c',
    'features.multi_agent=false',
    ...(model ? ['--model', model] : []),
    ...(effort === 'default' ? [] : ['-c', 'model_reasoning_effort="' + effort + '"']),
    '-',
  ]
}
export async function runModel(request, scratchRoot, service, onText) {
  const { id, runner, model, effort } = request
  const { prompt } = modelInput(request)
  if (typeof id !== 'string' || jobs.has(id)) throw new Error('执行编号无效。')
  const controller = new AbortController()
  jobs.set(id, controller)
  let cwd
  try {
    if ((runner === 'api' || providers[runner]?.endpoint) && service)
      return await service(request, controller.signal)
    const args = runnerArgs(runner, model, effort)
    const cmd = await executable(runner)
    cwd = await mkdtemp(path.join(scratchRoot, 'run-'))
    const result = await execute(cmd, args, {
      cwd,
      input: prompt,
      timeout: 180000,
      signal: controller.signal,
      onOutput: runner === 'codex' && onText ? codexTextEvents(onText) : undefined,
    })
    if (result.code !== 0) {
      if (runner === 'claude' && result.stdout.trim().startsWith('{')) {
        try {
          const record = cliResult(runner, result.stdout, model)
          if (record.error) return record
        } catch {}
      }
      throw new Error(
        '运行器未能完成任务，请检查登录、额度、网络及 CLI 版本。' +
          (result.stderr.split(/\r?\n/).filter(Boolean).at(-1) || '').slice(0, 700),
      )
    }
    return cliResult(runner, result.stdout, model)
  } finally {
    jobs.delete(id)
    if (cwd) await rmdir(cwd).catch(() => {})
  }
}
export function cliResult(runner, stdout, requestedModel) {
  if (runner === 'claude') {
    const data = JSON.parse(stdout)
    const u = data.usage || {}
    const input = Number.isSafeInteger(u.input_tokens)
      ? u.input_tokens + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
      : undefined
    const models = Object.keys(data.modelUsage || {})
    return {
      text: !data.is_error && typeof data.result === 'string' ? data.result.trim().slice(0, 90000) : '',
      ...(data.is_error && { error: 'Claude Code 未完成本次任务。' }),
      model: models.join('、') || requestedModel,
      usage: tokenUsage(input, u.output_tokens, undefined, u.cache_read_input_tokens),
      cost: reportedCost(data.total_cost_usd, 'USD'),
    }
  }
  const messages = []
  let usage,
    model = requestedModel
  for (const line of stdout.split(/\r?\n/)) {
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e.type === 'item.completed' && e.item?.type === 'agent_message') messages.push(e.item.text)
    if (e.type === 'turn.completed' && e.usage) {
      const u = e.usage
      usage = tokenUsage(
        u.input_tokens,
        u.output_tokens,
        u.total_tokens,
        u.cached_input_tokens,
        u.reasoning_output_tokens,
      )
    }
    if (typeof e.model === 'string') model = e.model
  }
  return { text: messages.join('\n\n').trim().slice(0, 90000), model, usage }
}
export const cancelRun = (id) => jobs.get(id)?.abort()
export const cancelAll = () => {
  for (const job of jobs.values()) job.abort()
}

import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { capabilities, byCapability, dependencies } from '../shared/flow-catalog.mjs'
import { endpointFor, providers } from '../shared/providers.mjs'
import { baseline, captureInput, hash, modelPrompt, readSections } from './flow-content.mjs'
import { createAdapters } from './flow-adapters.mjs'
import { createFigmaBridge } from './figma-bridge.mjs'

const now = () => new Date().toISOString()
const fail = (message) => {
  throw new Error(message)
}
const uidPattern = /^[a-zA-Z0-9_-]{1,120}$/
const finished = (s) => s.state === 'done'
const figmaKey = (job) => job.id + '/design'
function log(job, text) {
  job.events.push({ at: now(), text })
  if (job.events.length > 220) job.events.shift()
}
function modelRoute(settings, id, spec) {
  const review = id === 'review'
  const override = spec.runner
  const runner =
    override && override !== 'default'
      ? override
      : review && settings.reviewRunner && settings.reviewRunner !== 'same'
        ? settings.reviewRunner
        : settings.runner
  if (!Object.hasOwn(providers, runner)) fail('运行器无效。')
  const choice =
    review && settings.reviewRunner === runner && settings.reviewChoice?.runner === runner
      ? settings.reviewChoice
      : null
  if (spec.model !== undefined && (typeof spec.model !== 'string' || spec.model.length > 160))
    fail('模型标识无效。')
  const model =
    spec.model?.trim() ||
    choice?.model ||
    settings.models[runner] ||
    providers[runner].examples?.[0] ||
    ''
  const effort =
    choice?.effort ||
    settings.efforts?.[runner] ||
    (['codex', 'claude'].includes(runner) ? settings.effort : 'default')
  return { runner, model, effort, endpoint: endpointFor(runner, settings.endpoint) }
}
const summary = (job, space) => {
  let outdated = false
  try {
    outdated =
      captureInput(space, job.input.reqId, job.input.source?.id || 'none').fingerprint !==
      job.input.fingerprint
  } catch {
    outdated = true
  }
  return {
    id: job.id,
    spaceId: job.spaceId,
    instruction: job.instruction,
    at: job.at,
    updated: job.updated,
    state: job.state,
    reqId: job.input.reqId,
    reqTitle: job.input.title,
    code: job.input.code,
    schemaVersion: job.input.schemaVersion,
    prdVersion: job.input.prdVersion,
    source: job.input.source?.title || '',
    prior: job.input.prior?.name || '',
    outdated,
    events: job.events,
    steps: job.steps.map(({ sections, raw, route, link, calls, ...step }) => ({
      ...step,
      runner: route?.runner || 'local',
      model: step.report?.model || route?.model || '',
      transport: byCapability[step.id].transport,
    })),
  }
}
export function createFlowRuntime({
  dbFile,
  folder,
  workspace,
  invokeModel,
  cancelModel,
  connectors,
  readAxure,
  readFigma,
  bridge = createFigmaBridge(),
  changed = () => {},
}) {
  const adapters = createAdapters({ connectors, readAxure, readFigma })
  const db = new DatabaseSync(dbFile)
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS flow_jobs(id TEXT PRIMARY KEY,space TEXT NOT NULL,at TEXT NOT NULL,data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS flow_space ON flow_jobs(space,at); CREATE TABLE IF NOT EXISTS flow_outputs(space TEXT,req TEXT,kind TEXT,version INTEGER,job TEXT,PRIMARY KEY(space,req,kind,version),UNIQUE(job,kind));',
  )
  const get = db.prepare('SELECT data FROM flow_jobs WHERE space=? AND id=?')
  const put = db.prepare('UPDATE flow_jobs SET data=? WHERE id=? AND space=?')
  const list = db.prepare('SELECT data FROM flow_jobs WHERE space=? ORDER BY at DESC,rowid DESC')
  const active = new Map()
  let closed = false
  function spaceFor(spaceId) {
    return workspace().spaces.find((s) => s.id === spaceId) || fail('产品空间不存在。')
  }
  function read(spaceId, id) {
    const row = get.get(spaceId, id)
    return row ? JSON.parse(row.data) : fail('当前项目没有这条工作流。')
  }
  function save(job) {
    if (closed) return
    job.updated = now()
    put.run(JSON.stringify(job), job.id, job.spaceId)
    changed(job.spaceId)
  }
  const resolveFile = (asset, ext) => {
    if (!/^[0-9a-f]{64}$/.test(asset.hash) || !capabilities.some((c) => c.ext === ext))
      fail('无效的成果文件。')
    return path.join(folder, asset.hash + '.' + ext)
  }
  for (const row of db.prepare('SELECT data FROM flow_jobs').all()) {
    const job = JSON.parse(row.data)
    if (['ready', 'running', 'waiting'].includes(job.state)) {
      job.state = 'paused'
      for (const step of job.steps)
        if (step.state === 'running') {
          step.state = 'pending'
          for (const call of step.calls || []) if (!call.status) call.status = '已停止'
        }
      log(job, '上次运行已中断，可从未完成的步骤继续。')
      save(job)
    }
  }
  async function create(request) {
    const { id, spaceId, reqId, instruction, sourceId, steps } = request
    if (
      typeof id !== 'string' ||
      !uidPattern.test(id) ||
      typeof instruction !== 'string' ||
      !instruction.trim() ||
      instruction.length > 2500
    )
      fail('请填写 2500 字以内的工作指令。')
    const space = spaceFor(spaceId),
      previous = get.get(spaceId, id)
    if (previous) return summary(JSON.parse(previous.data), space)
    if (!Array.isArray(steps) || !steps.length || steps.length > capabilities.length)
      fail('请选择工作流步骤。')
    const selected = steps.map((s) => s.id)
    if (
      new Set(selected).size !== steps.length ||
      selected.some((k) => !Object.hasOwn(byCapability, k))
    )
      fail('工作流包含未知或重复的能力。')
    const input = captureInput(space, reqId, sourceId)
    if (request.includeChat) {
      const thread = space.activeConversationId || 'main'
      input.discussion = space.runs
        .filter((r) => r.conversationId === thread && r.status === '完成')
        .slice(0, 5)
        .reverse()
        .map((r) => '用户：' + r.prompt.slice(0, 500) + '\n助手：' + r.reply.slice(0, 1100))
        .join('\n')
    }
    if (request.prior) {
      const { step } = output(spaceId, request.prior.job, request.prior.kind)
      if (!finished(step)) fail('请先完成所选的来源成果。')
      input.prior = {
        job: request.prior.job,
        kind: step.id,
        name: step.asset.name,
        hash: step.asset.hash,
        version: step.asset.version,
        sections: step.sections.slice(0, 20).map((s) => ({
          title: s.title,
          lines: s.lines.slice(0, 10).map((v) => v.slice(0, 400)),
        })),
      }
    }
    const settings = workspace().settings,
      at = now()
    const job = {
      protocol: 1,
      id,
      spaceId,
      instruction: instruction.trim(),
      input,
      at,
      updated: at,
      state: 'ready',
      events: [],
      steps: capabilities
        .filter((c) => selected.includes(c.id))
        .map((c) => {
          const spec = steps.find((s) => s.id === c.id)
          const link = String(spec.link || '').trim()
          if (link.length > 1800) fail('外部资源地址过长。')
          if (c.id === 'feishu' && !link) fail('请填写飞书文档链接。')
          return {
            id: c.id,
            state: 'pending',
            attempts: 0,
            deps: dependencies(c.id, selected),
            link,
            route: c.source ? null : modelRoute(settings, c.id, spec),
          }
        }),
    }
    log(job, '已保存输入版本和执行计划。')
    db.prepare('INSERT INTO flow_jobs VALUES(?,?,?,?)').run(id, spaceId, at, JSON.stringify(job))
    launch(job)
    return summary(job, space)
  }
  async function archive(job, step, bytes, signal) {
    signal.throwIfAborted()
    const c = byCapability[step.id]
    const digest = hash(bytes),
      target = resolveFile({ hash: digest }, c.ext),
      temp = target + '.' + randomUUID() + '.tmp'
    await mkdir(folder, { recursive: true })
    try {
      await writeFile(temp, bytes, { flag: 'wx' })
      signal.throwIfAborted()
      await rename(temp, target)
    } finally {
      await rm(temp, { force: true })
    }
    signal.throwIfAborted()
    const version = db
      .prepare(
        'SELECT COALESCE(MAX(version),0)+1 AS v FROM flow_outputs WHERE space=? AND req=? AND kind=?',
      )
      .get(job.spaceId, job.input.reqId, step.id).v
    db.prepare('INSERT OR IGNORE INTO flow_outputs VALUES(?,?,?,?,?)').run(
      job.spaceId,
      job.input.reqId,
      step.id,
      version,
      job.id,
    )
    const actual = db
      .prepare('SELECT version FROM flow_outputs WHERE job=? AND kind=?')
      .get(job.id, step.id).version
    step.asset = {
      hash: digest,
      version: actual,
      bytes: bytes.length,
      name: (job.input.code || job.input.title) + '-' + c.title + '-v' + actual + '.' + c.ext,
      access: '当前项目',
      review: '待审核',
      at: now(),
      origin: c.adapter,
    }
  }
  async function execute(job, step, signal) {
    const c = byCapability[step.id]
    const title = job.input.title + ' · ' + c.title
    const adapter = adapters[step.id],
      ctx = { job, step, title, signal }
    if (!step.sections) {
      if (adapter.read) {
        const source = await adapter.read(ctx)
        signal.throwIfAborted()
        step.raw = source
        step.sections = [
          {
            title: source.source,
            lines: [String(source.text || '').slice(0, 10000) || '无文字记录'],
          },
        ]
      } else {
        const upstream = step.deps.map((id) => {
          const s = job.steps.find((v) => v.id === id)
          return { title: byCapability[id].title, sections: s.sections }
        })
        if (job.input.discussion)
          upstream.unshift({
            title: '助手对话',
            sections: [{ title: '最近问答', lines: job.input.discussion.split('\n') }],
          })
        if (job.input.prior)
          upstream.unshift({ title: job.input.prior.name, sections: job.input.prior.sections })
        const base = baseline(step.id, job.input, upstream)
        if (step.route.runner === 'local') step.sections = base
        else {
          const started = Date.now()
          const call = {
            id: randomUUID(),
            at: now(),
            runner: step.route.runner,
            model: step.route.model,
            effort: step.route.effort,
          }
          ;(step.calls ||= []).push(call)
          save(job)
          try {
            const result = await invokeModel({
              ...step.route,
              id: job.id + '-' + step.id,
              prompt: modelPrompt(step.id, job.input, job.instruction, base, upstream).slice(
                0,
                40000,
              ),
            })
            signal.throwIfAborted()
            const { text, error, ...report } = result
            step.report = { ...report, durationMs: Date.now() - started }
            Object.assign(call, step.report)
            if (error || !text) fail(error || '模型没有返回成果。')
            step.sections = readSections(text, step.id)
            call.status = '完成'
          } catch (error) {
            call.status = signal.aborted ? '已停止' : '失败'
            throw error
          }
        }
      }
      save(job)
    }
    const bytes = await adapter.render(ctx)
    await archive(job, step, bytes, signal)
  }
  function launch(job) {
    if (active.has(job.id)) return
    const controller = new AbortController(),
      token = { job, controller }
    active.set(job.id, token)
    job.state = 'running'
    log(job, '开始执行工作流。')
    save(job)
    void (async () => {
      try {
        for (;;) {
          controller.signal.throwIfAborted()
          const step = job.steps.find(
            (s) =>
              s.state === 'pending' &&
              s.deps.every((id) => finished(job.steps.find((v) => v.id === id))),
          )
          if (!step) break
          step.state = 'running'
          step.attempts++
          delete step.error
          log(job, '开始 · ' + byCapability[step.id].title)
          save(job)
          try {
            await execute(job, step, controller.signal)
            controller.signal.throwIfAborted()
            step.state = adapters[step.id].handoff && !step.receipt ? 'waiting' : 'done'
            log(
              job,
              byCapability[step.id].title +
                (step.state === 'waiting' ? ' · 等待 Figma 画布确认' : ' · 已校验并归档'),
            )
          } catch (e) {
            if (controller.signal.aborted) break
            step.state = 'failed'
            step.error = String(e.message || e).slice(0, 1200)
            log(job, byCapability[step.id].title + ' · ' + step.error)
          }
          save(job)
        }
        if (!controller.signal.aborted) {
          job.state = job.steps.every(finished)
            ? 'done'
            : job.steps.some((s) => s.state === 'failed')
              ? 'failed'
              : 'waiting'
          save(job)
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          job.state = 'failed'
          log(job, String(e.message || e))
          save(job)
        }
      } finally {
        if (active.get(job.id) === token) active.delete(job.id)
      }
    })()
  }
  function halt(job, state) {
    const token = active.get(job.id)
    if (token) {
      token.controller.abort()
      for (const s of job.steps) if (s.state === 'running') cancelModel(job.id + '-' + s.id)
    }
    bridge.revoke(figmaKey(job))
    for (const s of job.steps)
      if (s.state === 'running') {
        s.state = 'pending'
        for (const call of s.calls || []) if (!call.status) call.status = '已停止'
      }
    job.state = state
    log(job, state === 'paused' ? '已暂停，可从未完成的步骤继续。' : '已取消后续步骤。')
    save(job)
  }
  function control(spaceId, id, action) {
    spaceFor(spaceId)
    const token = active.get(id)
    const job = token?.job.spaceId === spaceId ? token.job : read(spaceId, id)
    if (action === 'cancel' || action === 'pause') {
      if (['done', 'canceled'].includes(job.state)) fail('工作流已结束。')
      halt(job, action === 'cancel' ? 'canceled' : 'paused')
    } else if (action === 'resume') {
      if (token) fail('上一步正在结束，请稍后继续。')
      if (!['failed', 'paused', 'ready'].includes(job.state)) fail('此工作流当前无法继续。')
      job.steps
        .filter((s) => s.state === 'failed')
        .forEach((s) => {
          s.state = 'pending'
        })
      launch(job)
    } else fail('未知的工作流操作。')
  }
  function current(spaceId, id) {
    spaceFor(spaceId)
    const live = active.get(id)?.job
    return live?.spaceId === spaceId ? live : read(spaceId, id)
  }
  function output(spaceId, id, kind) {
    const job = current(spaceId, id),
      step = job.steps.find((s) => s.id === kind)
    if (!step?.asset) fail('此步骤尚未产生成果。')
    return { job, step }
  }
  async function file(spaceId, id, kind) {
    const { step } = output(spaceId, id, kind)
    const bytes = await readFile(resolveFile(step.asset, byCapability[kind].ext))
    if (hash(bytes) !== step.asset.hash) fail('归档文件校验失败。')
    return { bytes, name: step.asset.name }
  }
  return {
    create,
    control,
    file,
    list(spaceId) {
      const space = spaceFor(spaceId)
      return list.all(spaceId).map((row) => summary(JSON.parse(row.data), space))
    },
    usage(spaceId) {
      spaceFor(spaceId)
      return list.all(spaceId).flatMap((row) => {
        const job = JSON.parse(row.data)
        return job.steps.flatMap((s) =>
          (s.calls || [])
            .filter((c) => c.status)
            .map((c) => ({
              ...c,
              title: job.input.title + ' · ' + byCapability[s.id].title,
              prompt: job.instruction,
              reply: '',
              refs: [],
            })),
        )
      })
    },
    search(spaceId, term) {
      const query = String(term || '')
        .trim()
        .toLowerCase()
        .slice(0, 300)
      if (!query) return []
      const hits = []
      for (const row of list.iterate(spaceId)) {
        const j = JSON.parse(row.data)
        for (const s of j.steps) {
          if (!s.asset) continue
          const title = s.asset.name,
            snippet = [j.input.title, j.instruction, ...s.sections.map((v) => v.title)].join(' · ')
          if ((title + ' ' + snippet).toLowerCase().includes(query))
            hits.push({
              id: j.id + '/' + s.id,
              page: 'assets',
              title,
              snippet: snippet.slice(0, 135),
            })
          if (hits.length >= 20) return hits
        }
      }
      return hits
    },
    async preview(spaceId, id, kind) {
      const { step } = output(spaceId, id, kind)
      const { bytes } = await file(spaceId, id, kind)
      return {
        sections: step.sections,
        html: kind === 'prototype' ? bytes.toString('utf8') : undefined,
        diagram: kind === 'flow' ? bytes.toString('utf8') : undefined,
        asset: step.asset,
        receipt: step.receipt,
      }
    },
    review(spaceId, id, kind, status) {
      const { job, step } = output(spaceId, id, kind)
      if (!finished(step) || !['已通过', '需修改', '待审核'].includes(status))
        fail('此成果当前无法审核。')
      step.asset.review = status
      log(job, byCapability[kind].title + ' · ' + status)
      save(job)
    },
    async pair(spaceId, id) {
      const { job, step } = output(spaceId, id, 'design')
      if (!['running', 'waiting', 'failed'].includes(job.state) || step.state !== 'waiting')
        fail('当前没有等待写入的 Figma 任务。')
      const { bytes } = await file(spaceId, id, 'design')
      return bridge.pair(
        figmaKey(job),
        JSON.parse(bytes),
        (receipt) => {
          const target = current(spaceId, id),
            s = target.steps.find((v) => v.id === 'design')
          if (!['running', 'waiting', 'failed'].includes(target.state) || s.state !== 'waiting')
            fail('工作流状态已变更。')
          s.receipt = { ...receipt, at: now() }
          s.state = 'done'
          log(target, 'Figma 已返回画布节点 ' + receipt.nodeId)
          if (target.steps.every(finished)) target.state = 'done'
          save(target)
          if (target.state === 'waiting' && !active.has(id)) launch(target)
        },
        () => {
          const j = current(spaceId, id)
          return (
            ['waiting', 'running', 'failed'].includes(j.state) &&
            j.steps.some((s) => s.id === 'design' && s.state === 'waiting')
          )
        },
      )
    },
    close() {
      for (const { job } of active.values()) halt(job, 'paused')
      closed = true
      bridge.close()
      db.close()
    },
  }
}

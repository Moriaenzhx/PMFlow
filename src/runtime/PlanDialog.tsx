import { useRef, useState } from 'react'
import { Layers3, Play, ScanText, Sparkles } from 'lucide-react'
import {
  capabilities,
  byCapability,
  dependencies,
  suggestCapabilities,
  type CapabilityId,
} from '../../shared/flow-catalog.mjs'
import { Choice } from '../Choice'
import { executeModel } from '../Inference'
import { modelOf, providers, resolveRunner, runnerIds } from '../domain/models'
import { uid } from '../domain/engine'
import type { Runner } from '../domain/types'
import { useApp } from '../state'
import { Button, Dialog, Field, Footer } from '../ui'
import { readableError, type FlowJob, type StepSpec } from './types'

export function PlanDialog({
  reqId,
  initial = '',
  jobs,
  close,
}: {
  reqId?: string
  initial?: string
  jobs: FlowJob[]
  close: () => void
}) {
  const { space, data, edit, go } = useApp()
  const [target, setTarget] = useState(
    space.requirements.find((r) => r.id === reqId)?.id || space.requirements[0]?.id || '',
  )
  const req = space.requirements.find((r) => r.id === target)
  const [source, setSource] = useState(''),
    [instruction, setInstruction] = useState(initial)
  const [prior, setPrior] = useState('')
  const [includeChat, setIncludeChat] = useState(/刚才|刚刚|上文|上面/.test(initial))
  const chatCount = Math.min(
    5,
    space.runs.filter(
      (r) => r.conversationId === (space.activeConversationId || 'main') && r.status === '完成',
    ).length,
  )
  const previous = jobs.flatMap((j) =>
    j.steps
      .filter((s) => s.state === 'done' && s.asset)
      .map((s) => ({ value: j.id + '/' + s.id, label: s.asset!.name, job: j.id, kind: s.id })),
  )
  const [selected, setSelected] = useState<CapabilityId[]>(suggestCapabilities(initial))
  const [routes, setRoutes] = useState<Partial<Record<CapabilityId, Runner | 'default'>>>({})
  const [models, setModels] = useState<Partial<Record<CapabilityId, string>>>({})
  const [links, setLinks] = useState<Partial<Record<CapabilityId, string>>>({})
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('')
  const lock = useRef(false),
    requestId = useRef(uid('flow'))
  const selectedCaps = capabilities.filter((c) => selected.includes(c.id))
  const inheritedFigma = space.designs?.[target]?.figma?.link || ''
  const sourceId = source === 'none' ? '' : source || req?.sourceId || ''
  const model = resolveRunner(data.settings)
  async function operate(name: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(name)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(readableError(e))
    } finally {
      lock.current = false
      setBusy('')
    }
  }
  function detect() {
    const ids = suggestCapabilities(instruction)
    setSelected(ids)
    setError(ids.length ? '' : '请选择这条指令需要的成果或工具。')
  }
  async function plan() {
    if (!window.pmflow || model === 'local' || !req) return
    await operate('规划', async () => {
      const prompt =
        '为产品经理规划任务。从以下能力中选出需要的步骤，严格返回 JSON {"steps":["能力 ID"]}，不执行任务。选择所需成果，只有明确需要外部设计或文档时选择相应读取工具。\n能力：' +
        JSON.stringify(capabilities.map(({ id, title, access }) => ({ id, title, access }))) +
        '\n项目：' +
        space.title +
        '\n需求：' +
        req.title +
        '\n指令：' +
        instruction
      const text = await executeModel({
        id: uid('plan'),
        runner: model,
        settings: data.settings,
        instruction: '规划工作流 · ' + instruction,
        input: { prompt },
        spaceId: space.id,
        edit,
        refs: [{ id: req.id, title: req.title, page: 'requirements' }],
      })
      let ids
      try {
        ids = JSON.parse(
          text
            .trim()
            .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
            .replace(/\s*\x60\x60\x60$/, ''),
        ).steps
      } catch {}
      if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Object.hasOwn(byCapability, id)))
        throw Error('模型没有返回有效的执行计划，可以按指令识别或直接勾选步骤。')
      setSelected([...new Set<CapabilityId>(ids)])
    })
  }
  async function start() {
    if (!req || !window.pmflow) return
    await operate('启动', async () => {
      const steps: StepSpec[] = selectedCaps.map((c) => ({
        id: c.id,
        runner: routes[c.id] || 'default',
        model: models[c.id],
        link: links[c.id] ?? (c.id === 'figmaRead' ? inheritedFigma : ''),
      }))
      const parent = previous.find((s) => s.value === prior)
      const job = await window.pmflow!.flowCreate({
        id: requestId.current,
        spaceId: space.id,
        reqId: req.id,
        sourceId: sourceId || (source === 'none' ? 'none' : ''),
        instruction: instruction.trim(),
        steps,
        includeChat: !!chatCount && includeChat,
        prior: parent && { job: parent.job, kind: parent.kind },
      })
      go('assets', job.id, undefined, '工作流')
    })
  }
  return (
    <Dialog
      title="新建工作流"
      subtitle={space.title + ' · Flow Runtime'}
      wide
      onClose={() => {
        if (!lock.current) close()
      }}
    >
      <div className="form-body stack flow-plan">
        <div className="form-grid">
          <Field label="关联需求">
            <Choice
              options={space.requirements.map((r) => ({
                value: r.id,
                label: [r.code, r.title].filter(Boolean).join(' '),
              }))}
              value={target}
              onValueChange={(v) => {
                setTarget(v)
                setSource('')
                setLinks({})
              }}
            />
          </Field>
          <Field label="输入资料">
            <Choice
              options={[
                { value: '', label: req?.sourceId ? '需求关联的原始资料' : '需求与当前方案' },
                { value: 'none', label: '仅需求与当前方案' },
                ...space.sources.map((s) => ({ value: s.id, label: s.title })),
              ]}
              value={source}
              onValueChange={setSource}
            />
          </Field>
        </div>
        {previous.length > 0 && (
          <Field label="复用项目成果">
            <Choice
              options={[{ value: '', label: '不附加' }, ...previous]}
              value={prior}
              onValueChange={setPrior}
            />
          </Field>
        )}
        {chatCount > 0 && (
          <label className="connection-check">
            <input
              type="checkbox"
              checked={includeChat}
              onChange={(e) => setIncludeChat(e.target.checked)}
            />
            附带当前助手对话的最近 {chatCount} 轮问答
          </label>
        )}
        <Field label="工作指令">
          <textarea
            maxLength={2500}
            value={instruction}
            rows={3}
            placeholder="例如：根据会议纪要完善 PRD，生成流程图、交互原型和评审 PPT。"
            onChange={(e) => setInstruction(e.target.value)}
          />
        </Field>
        <div className="actions">
          <Button icon={ScanText} disabled={!instruction.trim() || !!busy} onClick={detect}>
            识别步骤
          </Button>
          {model !== 'local' && (
            <Button icon={Sparkles} disabled={!instruction.trim() || !!busy} onClick={plan}>
              {busy === '规划'
                ? '模型规划中…'
                : '用 ' + (modelOf(data.settings, model) || providers[model].name) + ' 规划'}
            </Button>
          )}
        </div>
        <div className="flow-capabilities">
          {capabilities.map((c) => (
            <label key={c.id} className={selected.includes(c.id) ? 'chosen' : ''}>
              <input
                type="checkbox"
                checked={selected.includes(c.id)}
                onChange={(e) =>
                  setSelected((ids) =>
                    e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id),
                  )
                }
              />
              <span>
                {c.title}
                <small>
                  {c.adapter} · {c.transport}
                </small>
              </span>
            </label>
          ))}
        </div>
        {selectedCaps.length > 0 && (
          <section className="flow-plan-steps">
            <h3>
              <Layers3 size={16} />
              执行顺序
            </h3>
            {selectedCaps.map((c, i) => {
              const deps = dependencies(c.id, selected),
                runner = resolveRunner(data.settings, c.id === 'review')
              const choice = routes[c.id],
                activeRunner = choice && choice !== 'default' ? choice : runner
              return (
                <div key={c.id} className="flow-plan-row">
                  <div>
                    <strong>
                      {i + 1}. {c.title}
                    </strong>
                    <small>
                      {c.access}
                      {deps.length
                        ? ' · 依赖' + deps.map((k) => byCapability[k].title).join('、')
                        : ''}
                    </small>
                  </div>
                  {!c.source && (
                    <div className="stack">
                      <Choice
                        aria-label={c.title + '运行器'}
                        value={routes[c.id] || 'default'}
                        onValueChange={(v) => {
                          setRoutes((r) => ({ ...r, [c.id]: v as Runner | 'default' }))
                          setModels((m) => ({ ...m, [c.id]: '' }))
                        }}
                        options={[
                          {
                            value: 'default',
                            label:
                              '跟随设置 · ' +
                              (modelOf(data.settings, runner, c.id === 'review') ||
                                providers[runner].name),
                          },
                          ...runnerIds.map((id) => ({
                            value: id,
                            label: id === 'local' ? '本地模板' : providers[id].name,
                          })),
                        ]}
                      />
                      {activeRunner !== 'local' && (
                        <Choice
                          aria-label={c.title + '模型'}
                          editable
                          value={
                            models[c.id] ?? modelOf(data.settings, activeRunner, c.id === 'review')
                          }
                          onValueChange={(v) => setModels((m) => ({ ...m, [c.id]: v }))}
                          options={
                            data.settings.catalogs?.[activeRunner]?.models ||
                            providers[activeRunner].examples ||
                            []
                          }
                          placeholder="运行器默认模型"
                        />
                      )}
                    </div>
                  )}
                  {c.id === 'figmaRead' && (
                    <input
                      aria-label="Figma 画板链接"
                      value={links[c.id] ?? inheritedFigma}
                      placeholder="设计链接；留空读取桌面选区"
                      onChange={(e) => setLinks((v) => ({ ...v, figmaRead: e.target.value }))}
                    />
                  )}
                  {c.id === 'feishu' && (
                    <input
                      aria-label="飞书文档链接"
                      value={links.feishu || ''}
                      placeholder="飞书文档或知识库链接"
                      onChange={(e) => setLinks((v) => ({ ...v, feishu: e.target.value }))}
                    />
                  )}
                </div>
              )
            })}
          </section>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <Footer>
        <Button disabled={!!busy} onClick={close}>
          取消
        </Button>
        <Button
          variant="primary"
          icon={Play}
          disabled={!target || !instruction.trim() || !selected.length || !!busy}
          onClick={start}
        >
          {busy === '启动' ? '正在启动…' : '开始执行'}
        </Button>
      </Footer>
    </Dialog>
  )
}

import {
  Check,
  ChevronRight,
  Cloud,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  Save,
  Server,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Choice } from '../Choice'
import {
  catalogFor,
  effortNames,
  effortOf,
  endpointFor,
  modelOf,
  providers,
  rateKey,
  resolveRunner,
  runnerIds,
  runnerOptions,
  setEffort,
  setSelection,
  supportedEfforts,
} from '../domain/models'
import type { Effort, Runner, Settings } from '../domain/types'
import { useDiscovery, refreshModels } from '../modelDiscovery'
import { useApp } from '../state'
import { Badge, Button, Field, Glyph, PageHead, SectionHead, Tabs } from '../ui'
import { ModelUsage } from './ModelUsage'

const sourceIcons = {
  local: Cpu,
  codex: Terminal,
  claude: Terminal,
  ollama: HardDrive,
  lmstudio: HardDrive,
  deepseek: Cloud,
  qwen: Cloud,
  glm: Cloud,
  kimi: Cloud,
  api: Server,
}
type PriceDraft = { input: string; output: string; cached: string }
function checkedURL(text: string) {
  const url = new URL(text)
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw new Error('请填写 HTTPS 地址或本机 HTTP 地址。')
  return url.href.replace(/\/+$/, '')
}
export function SettingsPage() {
  const { data, commit, notify } = useApp()
  const { runtime, busy, error } = useDiscovery()
  const [tab, setTab] = useState('模型配置'),
    [source, setSource] = useState<Runner>(data.settings.runner)
  const [form, setForm] = useState<Settings>(() => structuredClone(data.settings))
  const [keys, setKeys] = useState<Record<string, string>>({}),
    [prices, setPrices] = useState<Record<string, PriceDraft>>({})
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false)
  const dirty = useRef(false),
    request = useRef(0),
    baseline = useRef(data.settings)
  const signature = JSON.stringify(data.settings)
  useEffect(() => {
    if (!dirty.current) {
      setForm(structuredClone(data.settings))
      baseline.current = data.settings
    }
  }, [signature])
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  function change(fn: (s: Settings) => void) {
    dirty.current = true
    setForm((current) => {
      const next = structuredClone(current)
      fn(next)
      return next
    })
  }
  function inspect(id: Runner) {
    request.current++
    setLoading(false)
    setSource(id)
  }
  const reviewSource =
    form.reviewRunner !== 'same' && form.reviewRunner !== 'local' ? form.reviewRunner : undefined
  const reviewCatalog = reviewSource ? catalogFor(form, reviewSource, runtime) : undefined
  const local = source === 'local',
    cli = source === 'codex' || source === 'claude'
  const info = runtime.find((r) => r.id === source)
  const catalog = local ? { models: [] } : catalogFor(form, source, runtime)
  const model = modelOf(form, source)
  const endpoint = endpointFor(source, form.endpoint) || ''
  const key = keys[endpoint] || ''
  const efforts = supportedEfforts(source, model, catalog.levels, form.customReasoning)
  const rateId = local ? '' : rateKey(form, source, model)
  const saved = form.rates?.[rateId],
    price = prices[rateId] || {
      input: saved ? String(saved.input) : '',
      output: saved ? String(saved.output) : '',
      cached: saved?.cached === undefined ? '' : String(saved.cached),
    }
  function route(next: string, review: boolean) {
    if (review && next === 'same') {
      change((s) => {
        s.reviewRunner = 'same'
      })
      inspect(form.runner)
      return
    }
    const id = next as Runner
    inspect(id)
    change((s) =>
      setSelection(
        s,
        id,
        modelOf(s, id) || (id !== 'local' ? catalogFor(s, id, runtime).models[0] : '') || '',
        runtime,
        review,
      ),
    )
  }
  function selectModel(name: string) {
    if (local) return
    change((s) => {
      s.models[source] = name
      if (
        !supportedEfforts(source, name, catalog.levels, s.customReasoning).includes(effortOf(s, source))
      )
        s.efforts = { ...s.efforts, [source]: 'default' }
    })
  }
  async function listModels() {
    if (local || cli || !window.pmflow) return
    const ticket = ++request.current
    setLoading(true)
    try {
      const result = await window.pmflow.modelCatalog(source, endpoint, key)
      if (ticket !== request.current) return
      change((s) => {
        s.catalogs = { ...s.catalogs, [source]: { ...result, endpoint } }
        if (!s.models[source] && result.models.length) s.models[source] = result.models[0]
        if (
          !supportedEfforts(source, modelOf(s, source), result.levels, s.customReasoning).includes(
            effortOf(s, source),
          )
        )
          s.efforts = { ...s.efforts, [source]: 'default' }
      })
      notify('已读取 ' + result.models.length + ' 个模型')
    } catch (e) {
      if (ticket === request.current) notify(String(e), true)
    } finally {
      if (ticket === request.current) setLoading(false)
    }
  }
  async function save() {
    if (saving) return
    setSaving(true)
    try {
      const next = structuredClone(form)
      for (const review of [false, true]) {
        const runner = resolveRunner(next, review)
        if (runner === 'api') checkedURL(next.endpoint || '')
        if (
          runner !== 'local' &&
          runner !== 'codex' &&
          runner !== 'claude' &&
          !modelOf(next, runner, review).trim()
        )
          throw new Error('请为' + providers[runner].name + '选择或填写模型标识。')
      }
      for (const [id, p] of Object.entries(prices)) {
        next.rates = { ...next.rates }
        if (!p.input && !p.output && !p.cached) {
          delete next.rates[id]
          continue
        }
        if (
          !p.input.trim() ||
          !p.output.trim() ||
          [p.input, p.output, p.cached || '0'].some((v) => !Number.isFinite(Number(v)) || Number(v) < 0)
        )
          throw new Error('费用估算需要有效的输入和输出单价。')
        next.rates[id] = {
          input: Number(p.input),
          output: Number(p.output),
          ...(p.cached ? { cached: Number(p.cached) } : {}),
        }
      }
      for (const [url, secret] of Object.entries(keys))
        if (secret) {
          if (!window.pmflow) throw new Error('请在桌面端保存密钥。')
          await window.pmflow.saveServiceKey(checkedURL(url), secret)
        }
      const before = baseline.current
      if (
        await commit((w) => {
          for (const k of [
            'runner',
            'reviewRunner',
            'reviewChoice',
            'endpoint',
            'customReasoning',
          ] as const) {
            if (JSON.stringify(next[k]) !== JSON.stringify(before[k]))
              Object.assign(w.settings, { [k]: next[k] })
          }
          for (const k of ['models', 'efforts', 'catalogs', 'rates'] as const) {
            const prev = before[k] || {},
              after = next[k] || {},
              merged = { ...w.settings[k] } as Record<string, unknown>
            for (const key of new Set([...Object.keys(prev), ...Object.keys(after)])) {
              const value = (after as Record<string, unknown>)[key]
              if (JSON.stringify(value) === JSON.stringify((prev as Record<string, unknown>)[key]))
                continue
              if (value === undefined) delete merged[key]
              else merged[key] = value
            }
            Object.assign(w.settings, { [k]: merged })
          }
        }, '模型设置已保存')
      ) {
        dirty.current = false
        baseline.current = next
        setForm(next)
        setKeys({})
        setPrices({})
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="page models-page">
      <PageHead title="模型与推理" subtitle="管理本机模型与云服务，为日常工作和方案评审选择模型。">
        <Button icon={RefreshCw} disabled={busy || !window.pmflow} onClick={() => void refreshModels()}>
          {busy ? '检测中…' : '重新检测'}
        </Button>
      </PageHead>
      <Tabs items={['模型配置', '用量记录']} value={tab} change={setTab} />
      {tab === '用量记录' ? (
        <ModelUsage />
      ) : (
        <form
          className="model-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <section className="panel pad">
            <SectionHead title="默认配置">
              <SlidersHorizontal size={16} />
            </SectionHead>
            <div className="form-grid">
              <Field label="默认运行器">
                <Choice
                  options={runnerOptions}
                  value={form.runner}
                  onValueChange={(v) => route(v, false)}
                />
              </Field>
              <Field label="方案评审运行器">
                <Choice
                  options={[{ value: 'same', label: '与默认运行器相同' }, ...runnerOptions]}
                  value={form.reviewRunner}
                  onValueChange={(v) => route(v, true)}
                />
              </Field>
            </div>
            {reviewSource && reviewCatalog && (
              <div className="form-grid review-config">
                <Field label="评审模型">
                  <Choice
                    editable
                    options={reviewCatalog.models}
                    value={modelOf(form, reviewSource, true)}
                    placeholder="运行器默认"
                    onValueChange={(v) =>
                      change((s) => setSelection(s, reviewSource, v, runtime, true))
                    }
                  />
                </Field>
                <Field label="评审推理强度">
                  <Choice
                    options={supportedEfforts(
                      reviewSource,
                      modelOf(form, reviewSource, true),
                      reviewCatalog.levels,
                      form.customReasoning,
                    ).map((value) => ({ value, label: effortNames[value] }))}
                    value={effortOf(form, reviewSource, true)}
                    onValueChange={(v) => change((s) => setEffort(s, reviewSource, v as Effort, true))}
                  />
                </Field>
              </div>
            )}
          </section>
          <section className="panel source-layout">
            <div className="source-index">
              <h2>模型来源</h2>
              {runnerIds.map((id, i) => {
                const p = providers[id],
                  r = runtime.find((x) => x.id === id),
                  selected = source === id
                return (
                  <div key={id}>
                    {(i === 0 || p.group !== providers[runnerIds[i - 1]].group) && <h3>{p.group}</h3>}
                    <button
                      type="button"
                      aria-pressed={selected}
                      className={selected ? 'selected' : ''}
                      onClick={() => inspect(id)}
                    >
                      <span className={'source-dot ' + (id === 'local' || r?.ready ? 'online' : '')} />
                      <span>{p.name}</span>
                      {r?.models.length ? <small>{r.models.length}</small> : null}
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="source-detail stack">
              <div className="source-identity">
                <Glyph icon={sourceIcons[source]} />
                <div>
                  <h2>{providers[source].name}</h2>
                  <span>{info?.version || providers[source].group}</span>
                </div>
                <Badge tone={local || info?.ready ? 'green' : 'gray'}>
                  {local
                    ? '可用'
                    : info?.auth ||
                      (cli || source === 'ollama' || source === 'lmstudio'
                        ? busy
                          ? '检测中'
                          : '待检测'
                        : 'API 服务')}
                </Badge>
              </div>
              {local ? (
                <>
                  <p className="muted">可离线整理信息、检查方案结构和检索工作区。</p>
                  <div className="discovered-models">
                    <h3>本机检测结果</h3>
                    {(['codex', 'claude', 'ollama', 'lmstudio'] as const).map((id) => {
                      const r = runtime.find((x) => x.id === id)
                      return (
                        <button type="button" key={id} onClick={() => inspect(id)}>
                          <Glyph icon={sourceIcons[id]} />
                          <span>
                            <strong>{providers[id].name}</strong>
                            <small>
                              {r?.models.length
                                ? r.models.slice(0, 2).join(' · ')
                                : r?.version ||
                                  (id === 'ollama' || id === 'lmstudio'
                                    ? endpointFor(id)
                                    : '本机命令行')}
                            </small>
                          </span>
                          <Badge tone={r?.ready ? 'green' : 'gray'}>
                            {r?.models.length
                              ? r.models.length + ' 个模型'
                              : r?.auth || (busy ? '检测中' : '待检测')}
                          </Badge>
                          <ChevronRight size={13} />
                        </button>
                      )
                    })}
                  </div>
                </>
              ) : (
                <>
                  {source === 'api' ? (
                    <Field label="兼容服务基础地址">
                      <input
                        value={form.endpoint || ''}
                        placeholder="https://…/v1"
                        onChange={(e) => {
                          const v = e.target.value
                          request.current++
                          setLoading(false)
                          change((s) => {
                            s.endpoint = v
                            s.models.api = ''
                            s.customReasoning = false
                            s.efforts = { ...s.efforts, api: 'default' }
                          })
                        }}
                      />
                    </Field>
                  ) : (
                    endpoint && (
                      <div className="endpoint">
                        <Server size={14} />
                        <code>{endpoint}</code>
                      </div>
                    )
                  )}
                  {!cli && (
                    <Field
                      label={providers[source].needsKey ? 'API 密钥' : 'API 密钥（选填）'}
                      hint="密钥按服务地址加密保存在本机。留空沿用已保存的密钥。"
                    >
                      <input
                        type="password"
                        autoComplete="off"
                        value={key}
                        disabled={!endpoint}
                        onChange={(e) => {
                          dirty.current = true
                          const v = e.target.value
                          setKeys((k) => ({ ...k, [endpoint]: v }))
                        }}
                      />
                    </Field>
                  )}
                  {info && !info.ready && (
                    <p className="hint">
                      {source === 'ollama'
                        ? '启动本机 Ollama 服务后可使用已下载的模型。'
                        : source === 'lmstudio'
                          ? '在 LM Studio 的 Developer 页面启动本地服务，再重新检测。'
                          : info.installed
                            ? '请在运行器中检查授权状态。'
                            : '安装后可重新检测，也可选择其他模型来源。'}
                    </p>
                  )}
                  <Field
                    label="模型标识"
                    hint={
                      cli
                        ? '可选本机目录中的模型，留空使用运行器默认值。'
                        : providers[source].examples && !form.catalogs?.[source]
                          ? '列表中包含预设模型，可读取服务目录或填写已开通的模型标识。'
                          : undefined
                    }
                  >
                    <Choice
                      editable
                      options={catalog.models}
                      value={form.models[source] ?? model}
                      onValueChange={selectModel}
                      placeholder={cli ? '运行器默认' : '选择或填写模型名称'}
                    />
                  </Field>
                  {!cli && (
                    <div>
                      <Button
                        icon={RefreshCw}
                        disabled={!window.pmflow || !endpoint || loading}
                        onClick={listModels}
                      >
                        {loading ? '读取中…' : '读取服务模型列表'}
                      </Button>
                    </div>
                  )}
                  {source === 'api' && (
                    <label className="check-choice">
                      <input
                        type="checkbox"
                        checked={!!form.customReasoning}
                        onChange={(e) => {
                          const enabled = e.target.checked
                          change((s) => {
                            s.customReasoning = enabled
                            if (!enabled) s.efforts = { ...s.efforts, api: 'default' }
                          })
                        }}
                      />
                      此服务支持 reasoning_effort
                    </label>
                  )}
                  <Field
                    label="推理强度"
                    hint={
                      efforts.length === 1
                        ? '当前模型使用服务默认策略。'
                        : source === 'qwen'
                          ? '低、中、高分别使用 1,024、4,096、8,192 个思考 Token 的预算。'
                          : undefined
                    }
                  >
                    <Choice
                      options={efforts.map((value) => ({ value, label: effortNames[value] }))}
                      disabled={efforts.length === 1}
                      value={effortOf(form, source)}
                      onValueChange={(v) =>
                        change((s) => {
                          s.efforts = { ...s.efforts, [source]: v as Effort }
                        })
                      }
                    />
                  </Field>
                  {model && (
                    <details className="price-editor">
                      <summary>费用估算单价</summary>
                      <small>人民币 / 百万 Token，按模型保存。服务未返回金额时使用。</small>
                      <div className="price-fields">
                        {(['input', 'output', 'cached'] as const).map((k, i) => (
                          <Field key={k} label={['输入单价', '输出单价', '缓存命中单价'][i]}>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={price[k]}
                              placeholder={k === 'cached' ? '同输入单价' : '未设置'}
                              onChange={(e) => {
                                dirty.current = true
                                const v = e.target.value
                                setPrices((p) => ({ ...p, [rateId]: { ...price, [k]: v } }))
                              }}
                            />
                          </Field>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
              <div className="source-default">
                {form.runner === source ? (
                  <span>
                    <Check size={14} /> 日常工作默认
                  </span>
                ) : (
                  <Button onClick={() => route(source, false)}>设为默认运行器</Button>
                )}
              </div>
            </div>
          </section>
          {error && (
            <div role="alert" className="form-error">
              {error}
            </div>
          )}
          <div className="model-save">
            <small>
              <Database size={13} />
              {window.pmflow ? '配置与执行记录保存在本机' : '浏览器预览 · 本机检测需要桌面端'}
            </small>
            <Button type="submit" variant="primary" icon={Save} disabled={saving || loading}>
              {saving ? '正在保存…' : '保存设置'}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

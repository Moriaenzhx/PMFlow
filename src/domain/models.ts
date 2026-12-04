import { effortNames, endpointFor, providers, supportedEfforts } from '../../shared/providers.mjs'
import type {
  AgentRun,
  Effort,
  ModelCatalog,
  ModelRate,
  ModelRunner,
  Runner,
  RuntimeInfo,
  Settings,
  TokenUsage,
} from './types'

export { effortNames, endpointFor, providers, supportedEfforts }
export const runnerIds = Object.keys(providers) as Runner[]
export const runnerOptions = runnerIds.map((value) => ({
  value,
  label: providers[value].name,
  group: providers[value].group,
}))
export function resolveRunner(settings: Settings, review = false) {
  return review && settings.reviewRunner !== 'same' ? settings.reviewRunner : settings.runner
}
export function modelOf(settings: Settings, runner: Runner, review = false) {
  if (review && settings.reviewRunner === runner && settings.reviewChoice?.runner === runner)
    return settings.reviewChoice.model
  return runner === 'local' ? '' : settings.models[runner] || providers[runner].examples?.[0] || ''
}
export function effortOf(settings: Settings, runner: Runner, review = false): Effort {
  if (review && settings.reviewRunner === runner && settings.reviewChoice?.runner === runner)
    return settings.reviewChoice.effort
  if (runner === 'local') return 'default'
  return (
    settings.efforts?.[runner] ??
    (runner === 'codex' || runner === 'claude' ? settings.effort : 'default')
  )
}
export function catalogFor(
  settings: Settings,
  runner: ModelRunner,
  runtime: RuntimeInfo[],
): ModelCatalog {
  const live = runtime.find((r) => r.id === runner)
  const saved = settings.catalogs?.[runner]
  if (live && (live.ready || live.models.length)) return live
  if (saved && saved.endpoint === endpointFor(runner, settings.endpoint)) return saved
  return { models: providers[runner].examples || [] }
}
export function setSelection(
  settings: Settings,
  runner: Runner,
  model: string,
  runtime: RuntimeInfo[],
  review: boolean,
) {
  const previous = effortOf(settings, runner, review)
  if (review) settings.reviewRunner = runner
  else settings.runner = runner
  if (runner === 'local') return
  const options = supportedEfforts(
    runner,
    model,
    catalogFor(settings, runner, runtime).levels,
    settings.customReasoning,
  )
  const effort = options.includes(previous) ? previous : 'default'
  if (review) settings.reviewChoice = { runner, model, effort }
  else {
    settings.models[runner] = model
    settings.efforts = { ...settings.efforts, [runner]: effort }
  }
}
export function setEffort(settings: Settings, runner: ModelRunner, effort: Effort, review = false) {
  if (review) {
    const model = modelOf(settings, runner, true)
    settings.reviewRunner = runner
    settings.reviewChoice = { runner, model, effort }
  } else settings.efforts = { ...settings.efforts, [runner]: effort }
}
export function rateKey(settings: Settings, runner: ModelRunner, model: string) {
  return JSON.stringify([runner, endpointFor(runner, settings.endpoint) || '', model])
}
export function estimate(usage?: TokenUsage, rate?: ModelRate) {
  if (!rate || usage?.input === undefined || usage.output === undefined) return
  const cached = Math.min(usage.input, usage.cached || 0)
  return {
    amount:
      ((usage.input - cached) * rate.input +
        cached * (rate.cached ?? rate.input) +
        usage.output * rate.output) /
      1000000,
    currency: 'CNY' as const,
    estimated: true,
  }
}
const number = new Intl.NumberFormat('zh-CN')
export const tokens = (value?: number) => (value === undefined ? '—' : number.format(value))
export function costLabel(cost?: AgentRun['cost']) {
  if (!cost) return '未提供'
  return (
    (cost.estimated ? '约 ' : '') +
    (cost.currency === 'USD' ? 'US$' : '¥') +
    new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 5 }).format(cost.amount)
  )
}
export function runSummary(run: AgentRun) {
  if (run.runner === 'local') return '本地规则 · 无模型调用'
  return [
    run.model || providers[run.runner].name,
    run.effort && effortNames[run.effort],
    run.usage?.total === undefined ? 'Token 未返回' : tokens(run.usage.total) + ' Token',
    ...(run.cost ? [costLabel(run.cost)] : []),
  ]
    .filter(Boolean)
    .join(' · ')
}

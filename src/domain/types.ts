import type { ConnectorBridge, Designs, TaskBinding } from './connections'
import type { FlowBridge } from '../runtime/types'
import type { ChatMessage } from '../../shared/conversation.mjs'
export type TopNavPage = 'requirements' | 'design' | 'assets' | 'delivery' | 'metrics' | 'knowledge'
export type Page = TopNavPage | 'home' | 'inbox' | 'product' | 'settings'
export type OptionalTopNavId =
  | 'inbox'
  | 'product'
  | 'methods'
  | 'templates'
  | 'cases'
  | 'models'
  | 'connectors'
  | 'team'
export type TopNavId = TopNavPage | OptionalTopNavId
export type Runner =
  | 'local'
  | 'codex'
  | 'claude'
  | 'ollama'
  | 'lmstudio'
  | 'deepseek'
  | 'qwen'
  | 'glm'
  | 'kimi'
  | 'api'
export type ModelRunner = Exclude<Runner, 'local'>
export type Effort =
  | 'default'
  | 'off'
  | 'on'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'
  | 'ultra'
export interface ModelCatalog {
  models: string[]
  levels?: Record<string, Effort[]>
  endpoint?: string
}
export interface TokenUsage {
  input?: number
  output?: number
  cached?: number
  reasoning?: number
  total?: number
}
export interface ModelCost {
  amount: number
  currency: 'CNY' | 'USD'
  estimated?: boolean
}
export interface ModelResult {
  text: string
  error?: string
  model?: string
  usage?: TokenUsage
  cost?: ModelCost
}
export interface ModelRate {
  input: number
  output: number
  cached?: number
}
export interface Settings {
  hiddenTopNav?: TopNavPage[]
  pinnedTopNav?: OptionalTopNavId[]
  runner: Runner
  reviewRunner: Runner | 'same'
  reviewChoice?: { runner: ModelRunner; model: string; effort: Effort }
  models: Record<'codex' | 'claude', string> & Partial<Record<ModelRunner, string>>
  endpoint?: string
  effort: Effort
  efforts?: Partial<Record<ModelRunner, Effort>>
  catalogs?: Partial<Record<ModelRunner, ModelCatalog>>
  rates?: Record<string, ModelRate>
  customReasoning?: boolean
}
export const defaultSettings: Settings = {
  hiddenTopNav: [],
  runner: 'local',
  reviewRunner: 'same',
  models: { codex: '', claude: '' },
  effort: 'default',
}
export interface Entry {
  id: string
  title: string
  at: string
}
export const sourceKinds = [
  '用户反馈',
  '会议纪要',
  '聊天记录',
  '业务文档',
  '竞品资料',
  '运营数据',
  '临时想法',
  '工单记录',
] as const
export type SourceKind = (typeof sourceKinds)[number]
export const insightKinds = [
  '新需求',
  '用户反馈',
  '产品缺陷',
  '业务规则',
  '产品机会',
  '待办事项',
  '风险事项',
  '已确认决策',
  '待确认问题',
] as const
export type InsightKind = (typeof insightKinds)[number]
export interface Source extends Entry {
  feishu?: {
    key: string
    revision: number
    link: string
    history?: { revision: number; title: string; body: string }[]
  }
  kind: SourceKind
  body: string
  state: '待整理' | '待确认' | '已归档'
  file?: { name: string; key: string }
}
export interface Insight extends Entry {
  sourceId: string
  kind: InsightKind
  evidence: string
  question: string
}
export const phases = ['需求分析', '方案设计', '方案评审', '交付中', '已上线', '已复盘'] as const
export type Phase = (typeof phases)[number]
export interface Requirement extends Entry {
  code?: string
  requester?: string
  iteration?: string
  summary?: string
  exclusions?: string
  nonfunctional?: string
  stepRoles?: string[]
  sourceId?: string
  insightId?: string
  priority: 'P0' | 'P1' | 'P2' | 'P3'
  phase: Phase
  problem: string
  goal: string
  constraints: string
  options: string
  method: string
  analysis: string
}
export const fieldLabels = {
  roles: '用户角色',
  objects: '业务对象',
  flow: '业务流程',
  modules: '功能模块',
  states: '状态流转',
  rules: '业务规则',
  interactions: '交互行为',
  permissions: '权限规则',
  data: '数据模型',
  exceptions: '异常处理',
  acceptance: '验收标准',
  metrics: '指标定义',
}
export type FieldKey = keyof typeof fieldLabels
export type Fields = Record<FieldKey, string>
export const emptyFields = (): Fields => ({
  roles: '',
  objects: '',
  flow: '',
  modules: '',
  states: '',
  rules: '',
  interactions: '',
  permissions: '',
  data: '',
  exceptions: '',
  acceptance: '',
  metrics: '',
})
export interface SchemaVersion {
  version: number
  fields: Fields
  at: string
}
export interface Schema extends Entry {
  reqId: string
  versions: SchemaVersion[]
}
export const artifactKinds = ['PRD', '业务流程图', '交互原型', '验收清单', '状态机图'] as const
export type ArtifactKind = (typeof artifactKinds)[number]
export interface ArtifactVersion {
  version: number
  schemaVersion: number
  body: string
  at: string
  manual?: boolean
}
export interface Artifact extends Entry {
  reqId: string
  schemaId: string
  kind: ArtifactKind
  versions: ArtifactVersion[]
}
export interface Check {
  label: string
  ok: boolean
  detail: string
}
export interface Review extends Entry {
  reqId: string
  schemaVersion: number
  checks: Check[]
  note: string
}
export interface Decision extends Entry {
  targetId: string
  body: string
}
export const taskStates = ['待开始', '进行中', '受阻', '已完成'] as const
export type TaskState = (typeof taskStates)[number]
export interface Task extends Entry {
  external?: TaskBinding
  reqId?: string
  sourceId?: string
  state: TaskState
  note: string
}
export interface Change extends Entry {
  reqId: string
  schemaId: string
  base: number
  fields: Fields
  reason: string
  state: '待确认' | '已应用' | '已退回'
  artifactVersions: Record<string, number>
}
export interface Release extends Entry {
  reqId: string
  version: string
  note: string
}
export interface Metric extends Entry {
  releaseId: string
  unit: string
  direction: '下降' | '上升'
  baseline: number
  target: number
  actual: number | null
  evidence: string
  history?: Pick<
    Metric,
    'at' | 'baseline' | 'target' | 'actual' | 'unit' | 'direction' | 'evidence'
  >[]
}
export type KnowledgeKind = '业务规则' | '决策记录' | '复盘记录' | '方法笔记'
export interface Knowledge extends Entry {
  kind: KnowledgeKind
  body: string
  refIds: string[]
}
export interface Ref {
  id: string
  title: string
  page: Page
}
export interface AgentRun extends Entry {
  conversationId?: string
  runner: Runner
  model?: string
  effort?: Effort
  usage?: TokenUsage
  cost?: ModelCost
  durationMs?: number
  prompt: string
  reply: string
  refs: Ref[]
  status: '完成' | '失败' | '已停止'
}
export interface ProductSpace extends Entry {
  activeConversationId?: string
  designs?: Record<string, Designs>
  acceptance?: Record<string, string[]>
  responsibilities?: { id: string; role: string; owner: string; authority: string }[]
  type: string
  context: string
  demo: boolean
  sources: Source[]
  insights: Insight[]
  requirements: Requirement[]
  schemas: Schema[]
  artifacts: Artifact[]
  reviews: Review[]
  decisions: Decision[]
  tasks: Task[]
  changes: Change[]
  releases: Release[]
  metrics: Metric[]
  knowledge: Knowledge[]
  runs: AgentRun[]
}
export interface Workspace {
  studioVersion?: 1
  format: 1
  activeId: string
  spaces: ProductSpace[]
  settings: Settings
}
export interface Nav {
  page: Page
  id?: string
  filter?: string
  tab?: string
}
export type Navigate = (page: Page, id?: string, filter?: string, tab?: string) => void
export type EditSpace = (
  action: (space: ProductSpace) => void,
  message?: string,
  spaceId?: string,
) => Promise<boolean>
export interface RuntimeInfo extends ModelCatalog {
  id: ModelRunner
  installed: boolean
  ready: boolean
  version: string
  auth: string
}
export interface SearchHit extends Ref {
  snippet: string
}
export type StoredFile = { name: string; key: string; text: string }
export type ModelRequest = {
  id: string
  runner: ModelRunner
  endpoint?: string
  model: string
  effort: Settings['effort']
} & ({ prompt: string; messages?: never } | { messages: ChatMessage[]; prompt?: never })
export interface Desktop extends ConnectorBridge, FlowBridge {
  readonly platform: string
  storageInfo(): Promise<{ used: number; total: number }>
  copyText(text: string): Promise<void>
  load(): Promise<{ revision: number; data: Workspace | null }>
  save(expected: number, data: Workspace): Promise<number>
  search(spaceId: string, term: string): Promise<SearchHit[]>
  importFile(): Promise<StoredFile | null>
  exportFile(name: string, content: string): Promise<boolean>
  exportPDF(name: string, html: string): Promise<boolean>
  exportOriginal(key: string, name: string): Promise<boolean>
  detect(): Promise<RuntimeInfo[]>
  serviceModels(endpoint: string, temporaryKey?: string): Promise<string[]>
  modelCatalog(runner: ModelRunner, endpoint?: string, temporaryKey?: string): Promise<ModelCatalog>
  saveServiceKey(endpoint: string, key: string): Promise<void>
  run(request: ModelRequest): Promise<string>
  runDetailed(request: ModelRequest): Promise<ModelResult>
  onReplyText(listener: (id: string, text: string) => void): () => void
  cancel(id: string): Promise<void>
}
declare global {
  interface Window {
    pmflow?: Desktop
  }
}

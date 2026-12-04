import { get, stamp, uid } from './engine.ts'
import { taskStates, type ProductSpace, type Source, type Task, type TaskState } from './types.ts'

export type Provider = 'figma' | 'feishu' | 'project' | 'jira'
export type Credentials = Partial<
  Record<'appId' | 'userKey' | 'site' | 'email' | 'cloudId' | 'secret', string>
>
export interface FigmaSnapshot {
  canReadMetadata?: boolean
  key: string
  name: string
  version: string
  selected: string
  image: string
  at: string
  note: string
  frames: { id: string; name: string; page: string }[]
  comments: {
    id: string
    text: string
    author: string
    at: string
    resolved: boolean
    node: string
  }[]
}
export interface AxureFile {
  key: string
  name: string
  entry?: string
}
export interface Designs {
  figma?: { link: string; auto: boolean; snapshot: FigmaSnapshot }
  axure?: {
    source?: AxureFile
    html?: AxureFile
    link?: string
    sitemap?: { text: string; at: string }
  }
}
export interface TaskRef {
  provider: 'bitable' | 'project' | 'jira'
  link: string
  titleField?: string
  statusField?: string
}
export interface RemoteTask {
  state: string
  label: string
  title: string
  free?: boolean
  suggested?: TaskState
  choices: { value: string; label: string }[]
}
export interface TaskBinding extends TaskRef {
  baseline: string
  mapping: Partial<Record<TaskState, string>>
}
export interface RemoteDoc {
  key: string
  title: string
  text: string
  revision: number
}
export interface TableRequest {
  link: string
  titleField: string
  statusField: string
  cursor?: string
}
export interface TableRow {
  id: string
  title: string
  state: string
  link: string
}
export interface PublishRequest {
  artifact: string
  title: string
  link: string
  folder: string
  lines: { kind: string; text: string }[]
}
export interface ConnectorBridge {
  connectorStatus(space: string): Promise<Partial<Record<Provider, Credentials>>>
  connectorSave(space: string, p: Provider, config: Credentials | null): Promise<void>
  connectorFigma(
    space: string,
    link: string,
    selected?: string,
    previous?: FigmaSnapshot,
  ): Promise<FigmaSnapshot>
  connectorDocument(space: string, link: string): Promise<RemoteDoc>
  connectorPublish(space: string, request: PublishRequest): Promise<{ key: string; link: string }>
  connectorTable(
    space: string,
    request: TableRequest,
  ): Promise<{ rows: TableRow[]; cursor: string }>
  connectorTask(
    space: string,
    ref: TaskRef,
    expected?: string,
    target?: string,
  ): Promise<RemoteTask>
  axureImport(kind: 'rp' | 'html'): Promise<AxureFile | null>
  axureOpen(key: string, name: string): Promise<void>
  axureSitemap(): Promise<{ text: string; at: string }>
  axurePreview(ref: { key?: string; entry?: string; link?: string }): Promise<void>
}
export function inferState(value: string): TaskState | undefined {
  return (
    taskStates.find((s) => s === value) ||
    (
      {
        'to do': '待开始',
        open: '待开始',
        未开始: '待开始',
        'in progress': '进行中',
        处理中: '进行中',
        blocked: '受阻',
        done: '已完成',
        完成: '已完成',
        closed: '已完成',
      } as Record<string, TaskState>
    )[value.toLowerCase()]
  )
}
export function taskIdentity(ref: TaskRef) {
  const u = new URL(ref.link)
  if (ref.provider === 'bitable')
    return [
      u.hostname,
      u.pathname,
      u.searchParams.get('table'),
      u.searchParams.get('record') || u.searchParams.get('record_id'),
    ].join('/')
  if (ref.provider === 'jira')
    return (
      u.origin +
      '/browse/' +
      (
        u.pathname.match(/\/browse\/([^/]+)\/?$/i)?.[1] ||
        u.searchParams.get('selectedIssue') ||
        ''
      ).toUpperCase()
    )
  return u.origin + u.pathname.replace(/\/$/, '') + (u.searchParams.get('selectedIssue') || '')
}
export function importRows(
  s: ProductSpace,
  refs: TableRequest,
  rows: TableRow[],
  mapping: Record<string, TaskState>,
) {
  for (const row of rows) {
    const ref: TaskRef = {
      provider: 'bitable',
      link: row.link,
      titleField: refs.titleField,
      statusField: refs.statusField,
    }
    const state = mapping[row.state] || inferState(row.state)
    if (!state) throw new Error('请先映射远端状态「' + (row.state || '空') + '」。')
    const existing = s.tasks.find(
      (t) => t.external?.provider === 'bitable' && taskIdentity(t.external) === taskIdentity(ref),
    )
    if (existing) {
      if (
        existing.external!.baseline !== row.state &&
        existing.external!.mapping[existing.state] !== existing.external!.baseline &&
        existing.state !== state
      )
        throw new Error('「' + existing.title + '」有尚未同步的本地改动，请在任务中处理。')
      if (existing.external!.baseline !== row.state) existing.state = state
      existing.external!.baseline = row.state
      existing.external!.mapping[state] = row.state
      existing.title = row.title || existing.title
    } else {
      const mapped = Object.fromEntries(
        Object.entries(mapping).map(([remote, local]) => [local, remote]),
      )
      s.tasks.unshift({
        id: uid('task'),
        title: row.title || row.id,
        state,
        note: '',
        at: stamp(),
        external: { ...ref, baseline: row.state, mapping: { ...mapped, [state]: row.state } },
      })
    }
  }
}
export function importDocument(space: ProductSpace, doc: RemoteDoc, link: string) {
  const current = space.sources.find((s) => s.feishu?.key === doc.key)
  if (current?.feishu) {
    const metadata = current.feishu
    if (metadata.revision > doc.revision) throw new Error('该文档已有更新版本，请重新读取。')
    if (current.body !== doc.text || current.title !== doc.title) {
      const history = (metadata.history ||= [])
      history.unshift({ revision: metadata.revision, title: current.title, body: current.body })
      current.title = doc.title
      current.body = doc.text
      current.at = stamp()
    }
    metadata.revision = doc.revision
    metadata.link = link
    return current.id
  }
  const source: Source = {
    id: uid('source'),
    at: stamp(),
    kind: '业务文档',
    state: '待整理',
    title: doc.title,
    body: doc.text,
    feishu: { key: doc.key, revision: doc.revision, link },
  }
  space.sources.unshift(source)
  return source.id
}
export function attachTask(s: ProductSpace, task: Task, binding: TaskBinding) {
  if (
    s.tasks.some(
      (t) =>
        t.id !== task.id &&
        t.external?.provider === binding.provider &&
        taskIdentity(t.external) === taskIdentity(binding),
    )
  )
    throw new Error('该事项已经关联到本空间的其他任务。')
  get(s.tasks, task.id).external = binding
}

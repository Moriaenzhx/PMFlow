import type { CapabilityId } from '../../shared/flow-catalog.mjs'
import type { AgentRun, ModelResult, Runner } from '../domain/types'
export type FlowState = 'ready' | 'running' | 'waiting' | 'paused' | 'failed' | 'done' | 'canceled'
export type StepState = 'pending' | 'running' | 'waiting' | 'failed' | 'done'
export type Approval = '待审核' | '已通过' | '需修改'
export interface FlowAsset {
  hash: string
  version: number
  name: string
  bytes: number
  at: string
  access: string
  origin: string
  review: Approval
}
export interface FlowStep {
  id: CapabilityId
  state: StepState
  deps: CapabilityId[]
  attempts: number
  runner: Runner
  model: string
  error?: string
  asset?: FlowAsset
  report?: Omit<ModelResult, 'text'> & { durationMs: number }
  receipt?: { nodeId: string; fileName: string; link: string; at: string }
}
export interface FlowJob {
  id: string
  spaceId: string
  instruction: string
  reqId: string
  reqTitle: string
  code: string
  source: string
  prior: string
  schemaVersion: number
  prdVersion: number
  outdated: boolean
  state: FlowState
  at: string
  updated: string
  steps: FlowStep[]
  events: { at: string; text: string }[]
}
export interface StepSpec {
  id: CapabilityId
  runner?: Runner | 'default'
  model?: string
  link?: string
}
export interface FlowPreview {
  sections: { title: string; lines: string[] }[]
  html?: string
  diagram?: string
  asset: FlowAsset
  receipt?: FlowStep['receipt']
}
export interface FlowBridge {
  flowDetect(): Promise<{ name: string; tools: string[]; error?: string }[]>
  flowList(space: string): Promise<FlowJob[]>
  flowUsage(space: string): Promise<AgentRun[]>
  flowCreate(request: {
    id: string
    spaceId: string
    reqId: string
    sourceId: string
    instruction: string
    steps: StepSpec[]
    includeChat?: boolean
    prior?: { job: string; kind: CapabilityId }
  }): Promise<FlowJob>
  flowControl(space: string, id: string, action: 'pause' | 'cancel' | 'resume'): Promise<void>
  flowExport(space: string, id: string, kind: CapabilityId, open?: boolean): Promise<boolean>
  flowOfficePDF(space: string, id: string, kind: CapabilityId): Promise<boolean>
  flowPreview(space: string, id: string, kind: CapabilityId): Promise<FlowPreview>
  flowReview(space: string, id: string, kind: CapabilityId, status: Approval): Promise<void>
  flowPairFigma(space: string, id: string): Promise<string>
  flowPluginFolder(useAssignedId?: boolean): Promise<void>
  onFlowChanged(listener: (spaceId: string) => void): () => void
}
export const states: Record<FlowState | StepState, string> = {
  ready: '待运行',
  pending: '待执行',
  running: '运行中',
  waiting: '等待 Figma',
  paused: '已暂停',
  failed: '需处理',
  done: '已完成',
  canceled: '已取消',
}
export const readableError = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  )

import type { Runner, Effort, Settings } from '../src/domain/types'
export const providers: Record<
  Runner,
  { name: string; group: string; endpoint?: string; needsKey?: boolean; examples?: string[] }
>
export const effortNames: Record<Effort, string>
export function endpointFor(runner: Runner, custom?: string): string | undefined
export function supportedEfforts(
  runner: Runner,
  model: string,
  levels?: Record<string, Effort[]>,
  customReasoning?: Settings['customReasoning'],
): Effort[]
export function reasoningFields(runner: Runner, effort?: Effort): Record<string, unknown>

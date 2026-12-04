export type CapabilityId =
  | 'figmaRead'
  | 'axure'
  | 'feishu'
  | 'prd'
  | 'flow'
  | 'prototype'
  | 'mindmap'
  | 'dictionary'
  | 'acceptance'
  | 'design'
  | 'review'
  | 'slides'
export interface Capability {
  id: CapabilityId
  title: string
  adapter: string
  transport: string
  ext: string
  access: string
  source?: boolean
}
export const capabilities: Capability[]
export const byCapability: Record<CapabilityId, Capability>
export function suggestCapabilities(instruction: string): CapabilityId[]
export function isWorkflowInstruction(text: string): boolean
export function dependencies(id: CapabilityId, selected: CapabilityId[]): CapabilityId[]

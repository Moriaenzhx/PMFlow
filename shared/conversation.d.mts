export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}
export const maxModelInput: number
export function conversationText(messages: readonly ChatMessage[]): string
export function modelInput(request: { prompt?: string; messages?: ChatMessage[] }): {
  prompt: string
  messages: ChatMessage[]
}

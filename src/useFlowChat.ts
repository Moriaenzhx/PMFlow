import { useChatRuntime } from './ChatRuntime'
import { conversationId, conversationRuns, prepareChat } from './domain/chat'
import { get, stamp, uid } from './domain/engine'
import { modelOf, resolveRunner } from './domain/models'
import { executeModel, runnerName } from './Inference'
import { useApp } from './state'
import { useFlows } from './runtime/FlowContext'

export function useFlowChat(
  review = false,
  documentId?: string,
  attachments: readonly string[] = [],
) {
  const { space, data, nav, edit, notify } = useApp()
  const runtime = useChatRuntime()
  const { jobs } = useFlows()
  const pending = runtime.pending.get(space.id)
  const focus = documentId ? { ...nav, id: documentId } : nav
  const preview = (question: string) =>
    prepareChat(space, focus, question.trim(), attachments, jobs)
  const turns = conversationRuns(space)

  function send(text: string) {
    const question = text.trim()
    if (!question || runtime.busy(space.id)) return false
    const settings = data.settings
    const runner = resolveRunner(settings, review)
    if (runner !== 'local' && !window.pmflow) {
      notify('请在桌面版使用所选模型，或切换到本地规则。', true)
      return false
    }
    let plan: ReturnType<typeof preview>
    try {
      plan = preview(question)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true)
      return false
    }
    const id = uid('run'),
      thread = conversationId(space)
    const turn = {
      id,
      question,
      label: modelOf(settings, runner, review) || runnerName[runner],
      text: '',
    }
    return runtime.start(space.id, turn, (partialReply) =>
      runner === 'local'
        ? edit(
            (s) => {
              s.runs.unshift({
                id,
                at: stamp(),
                title: question.slice(0, 52),
                prompt: question,
                reply: plan.localReply,
                runner,
                conversationId: thread,
                status: '完成',
                refs: plan.refs,
              })
            },
            undefined,
            space.id,
          )
        : executeModel({
            id,
            runner,
            settings,
            review,
            instruction: question,
            input: { messages: plan.messages },
            conversationId: thread,
            refs: plan.refs,
            spaceId: space.id,
            edit,
            partialReply,
          }),
    )
  }
  async function newConversation() {
    if (runtime.busy(space.id)) return false
    return edit(
      (s) => {
        s.activeConversationId = uid('chat')
      },
      undefined,
      space.id,
    )
  }
  async function continueFrom(runId: string) {
    if (runtime.busy(space.id)) return false
    return edit(
      (s) => {
        const run = get(s.runs, runId)
        if (run.status !== '完成') throw new Error('这次运行没有可继续的回复。')
        s.activeConversationId = run.conversationId ||= uid('chat')
      },
      undefined,
      space.id,
    )
  }
  return {
    review,
    turns,
    pending,
    preview,
    send,
    newConversation,
    continueFrom,
    stop: () => runtime.stop(space.id),
  }
}

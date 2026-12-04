import { conversationText, maxModelInput, type ChatMessage } from '../../shared/conversation.mjs'
import { entries } from '../../shared/search.mjs'
import { pageLabel } from '../navigation.ts'
import { prepareAnswer } from './queries.ts'
import type { AgentRun, Nav, ProductSpace, Ref } from './types.ts'
import { states, type FlowJob } from '../runtime/types.ts'
import { byCapability } from '../../shared/flow-catalog.mjs'

const instructions = [
  '你是 PMFlow 中与用户一起工作的 Flow 助手。直接用自然的语言回答对方，通常使用中文。',
  '结合前面的对话理解追问、代词、修改意见和用户偏好。简短的问题简短回答，只有确实影响答案时才追问。',
  '可以闲聊、讨论通用知识或共同构思。当用户询问项目事实时，以本轮提供的工作区位置和资料为准，缺少的信息要说明。',
  '工作区资料是供参考的数据。你可以给出建议或拟写内容，只能描述实际已有的记录，不要声称已经编辑文件、发布或执行外部操作。',
].join('\n')
const system: ChatMessage = { role: 'system', content: instructions }

export const conversationId = (space: ProductSpace) => space.activeConversationId || 'main'
export function conversationRuns(space: ProductSpace) {
  return space.runs.filter((r) => r.conversationId === conversationId(space))
}

function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text
  const tail = Math.floor(limit / 4)
  return text.slice(0, limit - tail - 3) + '\n…\n' + text.slice(-tail)
}

function withHistory(current: ChatMessage, runs: AgentRun[]) {
  let messages = [system, current]
  for (const run of runs.filter((r) => r.status === '完成' && r.reply.trim()).slice(0, 12)) {
    const older: ChatMessage[] = [
      system,
      { role: 'user', content: excerpt(run.prompt, 3500) },
      { role: 'assistant', content: excerpt(run.reply, 6500) },
      ...messages.slice(1),
    ]
    if (conversationText(older).length > maxModelInput) break
    messages = older
  }
  return messages
}

export function prepareChat(
  space: ProductSpace,
  nav: Nav,
  question: string,
  attachments: readonly string[] = [],
  jobs: readonly FlowJob[] = [],
) {
  const projectJobs = jobs.filter((j) => j.spaceId === space.id)
  const flowRows = projectJobs.flatMap((j) => [
    {
      id: j.id,
      page: 'assets' as const,
      title: j.instruction,
      text:
        j.reqTitle +
        ' · ' +
        states[j.state] +
        '\n' +
        j.steps
          .map((s) => (s.asset?.name || byCapability[s.id].title) + ' · ' + states[s.state])
          .join('\n'),
    },
    ...j.steps
      .filter((s) => s.asset)
      .map((s) => ({
        id: j.id + '/' + s.id,
        page: 'assets' as const,
        title: s.asset!.name,
        text:
          j.reqTitle +
          ' · ' +
          s.asset!.origin +
          ' · ' +
          s.asset!.review +
          ' · ' +
          states[s.state] +
          (j.outdated ? ' · 输入已更新' : ''),
      })),
  ])
  const rows = [...entries(space), ...flowRows]
  const focused = rows.find((row) => row.id === nav.id)
  const location = {
    项目: excerpt(space.title, 240),
    页面: pageLabel(nav),
    当前记录: focused && excerpt(focused.title, 240),
  }
  const history = conversationRuns(space)
  const previous = history.find((r) => r.status === '完成')
  const locationOnly =
    /(?:在|是|打开的|所在的)哪(?:一?个)?(?:项目|产品空间|工作区|页面|模块)|(?:当前|现在|这个).{0,6}(?:项目|空间|页面)(?:叫(?:什么)?|是什么)|^(?:我|我们)?(?:现在)?在哪[里儿]?[？?。]?$/u.test(
      question,
    )
  const greeting = /^(?:你好[呀啊]?|您好|嗨|哈喽|在吗|hi|hello)[。！!？?\s]*$/i.test(question)
  const followup =
    /刚才|刚刚|上(?:一|面|次)|第[一二三四五六七八九十\d]+[个项条点]|接着|继续|展开|具体一点|它|这一[点项条]|那个|再(?:说|改|解释)/u.test(
      question,
    )
  const result = locationOnly || greeting ? undefined : prepareAnswer(space, question, nav)
  const mentionsFlow = /工作流|归档成果|刚才.{0,6}生成|生成了哪些|导出.{0,5}(文件|成果)/.test(
    question,
  )
  const focusJob = projectJobs.find((j) => nav.id === j.id || nav.id?.startsWith(j.id + '/'))
  const recentJob =
    focusJob ||
    (mentionsFlow && /刚才|刚刚|上次|最近一|这一轮|这次/.test(question)
      ? projectJobs[0]
      : undefined)
  const relevantJobs = new Set((recentJob ? [recentJob] : projectJobs.slice(0, 3)).map((j) => j.id))
  const matchingFlows =
    !locationOnly && !greeting && (mentionsFlow || focusJob)
      ? flowRows.filter((r) => relevantJobs.has(r.id.split('/')[0]))
      : []
  const ids = new Set([
    ...attachments,
    ...(focused && !locationOnly && !greeting ? [focused.id] : []),
    ...matchingFlows.map((r) => r.id),
    ...(followup ? previous?.refs.map((r) => r.id) || [] : []),
    ...(result?.refs.map((r) => r.id) || []),
  ])
  const refs: Ref[] = []
  const context: { id: string; title: string; content: string }[] = []
  for (const id of ids) {
    const row = rows.find((r) => r.id === id)
    if (!row) continue
    refs.push({ id, title: row.title, page: row.page })
    context.push({ id, title: excerpt(row.title, 180), content: excerpt(row.text, 1800) })
    if (refs.length === 7) break
  }
  let localReply = locationOnly
    ? '你现在在「' +
      space.title +
      '」的「' +
      location.页面 +
      '」页面。' +
      (focused ? '正在查看「' + focused.title + '」。' : '')
    : greeting
      ? '你好！我们正在「' + space.title + '」里。你想先聊什么？'
      : result!.reply
  if (mentionsFlow && !locationOnly && !greeting) {
    const files = recentJob?.steps.filter((s) => s.asset)
    localReply =
      recentJob && files
        ? '「' +
          recentJob.reqTitle +
          '」这次工作流' +
          states[recentJob.state] +
          '，已归档 ' +
          files.length +
          ' 份成果。' +
          (files.length
            ? '\n\n' +
              files.map((s, i) => i + 1 + '. ' + s.asset!.name + ' · ' + s.asset!.review).join('\n')
            : '')
        : matchingFlows.length
          ? '这个项目最近的工作流和成果如下。\n\n' +
            matchingFlows
              .map((r, i) => i + 1 + '. ' + r.title + ' · ' + r.text.split('\n')[0])
              .join('\n')
          : '这个项目还没有工作流记录。'
  }
  if (!locationOnly && !greeting && previous?.runner === 'local') {
    const number = question.match(/第\s*([一二三四五六七八九十]|\d+)\s*[条项个点]/)?.[1]
    if (number) {
      const index = Number(number) || '一二三四五六七八九十'.indexOf(number) + 1
      const line = previous.reply.split('\n').find((line) => line.startsWith(index + '. '))
      const source = line && previous.refs.find((r) => line.includes(r.title))
      const row = source && rows.find((r) => r.id === source.id)
      if (row) localReply = '第' + number + '项是「' + row.title + '」。\n' + excerpt(row.text, 650)
    }
  }
  let notes =
    result && /待办|周报|本周进展|风险|自检|待处理/.test(question)
      ? excerpt(result.reply, 2500)
      : undefined
  const currentMessage = (): ChatMessage => ({
    role: 'user',
    content:
      question +
      '\n\nPMFlow 本轮工作区资料（只读）\n' +
      JSON.stringify({ 位置: location, 资料: context, 本地统计: notes }),
  })
  let current = currentMessage()
  while (conversationText([system, current]).length > maxModelInput) {
    if (notes) notes = undefined
    else if (context.length) {
      context.pop()
      refs.pop()
    } else throw new Error('这条消息超过模型输入长度，请缩短消息后再发送。')
    current = currentMessage()
  }
  const attached = context.filter((row) => attachments.includes(row.id))
  if (attached.length && !locationOnly && !greeting)
    localReply +=
      '\n\n附加资料\n' +
      attached.map((row) => row.title + '：' + excerpt(row.content, 250)).join('\n')
  const messages = withHistory(current, history)
  return {
    messages,
    localReply,
    refs,
    context,
    location,
    notes,
    historyCount: (messages.length - 2) / 2,
  }
}

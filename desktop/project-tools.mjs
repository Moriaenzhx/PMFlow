import { id, jiraSite, webLink } from './connector-http.mjs'

export async function readJira(request, auth, ref) {
  const site = jiraSite(auth.site)
  const url = webLink(ref.link, ['atlassian.net'])
  const key =
    url.pathname.match(/\/browse\/([A-Z][A-Z0-9_]*-\d+)\/?$/i)?.[1] ||
    url.searchParams.get('selectedIssue')
  if (url.origin !== site || !/^[A-Z][A-Z0-9_]*-\d+$/i.test(key || ''))
    throw new Error('请使用已配置 Jira 站点的事项链接。')
  const root = auth.cloudId ? 'https://api.atlassian.com/ex/jira/' + id(auth.cloudId) : site
  const base = root + '/rest/api/3/issue/' + key
  const headers = {
    Authorization: 'Basic ' + Buffer.from(auth.email + ':' + auth.secret).toString('base64'),
  }
  const [issue, data] = await Promise.all([
    request(base + '?fields=summary,status', headers),
    request(base + '/transitions', headers),
  ])
  const status = issue.fields.status
  const choices = (data.transitions || []).map((t) => ({
    value: String(t.to.id),
    label: t.to.name,
    action: String(t.id),
  }))
  return {
    title: issue.fields.summary,
    state: String(status.id),
    label: status.name,
    choices,
    suggested: { done: '已完成', new: '待开始', indeterminate: '进行中' }[
      status.statusCategory?.key
    ],
    write: (value) => {
      const transition = choices.find((c) => c.value === value)
      if (!transition) throw new Error('Jira 当前没有通往目标状态的转换。')
      return request(base + '/transitions', headers, { transition: { id: transition.action } })
    },
  }
}

export async function readProject(request, headers, ref) {
  const url = webLink(ref.link, ['project.feishu.cn'])
  const m = url.pathname.match(/^\/([\w-]+)\/([\w-]+)\/detail\/(\d+)\/?$/)
  if (!m || !Number.isSafeInteger(Number(m[3])))
    throw new Error('请粘贴飞书项目工作项的详情链接（空间/工作项类型/detail/数字 ID）。')
  const [, project, type, number] = m
  const base = 'https://project.feishu.cn/open_api/' + project
  const route = base + '/work_item/' + type
  const [result, workflow] = await Promise.all([
    request(route + '/query', headers, { work_item_ids: [Number(number)] }),
    request(route + '/' + number + '/workflow/query', headers, {}),
  ])
  const item = result.data?.[0]
  if (!item) throw new Error('没有找到工作项，请检查空间、工作项类型及插件权限。')
  const status = item.work_item_status
  const state = status?.state_key
  if (!state) throw new Error('此工作项没有可同步的状态流。请选择使用状态流的工作项。')
  const nodes = workflow.data?.state_flow_nodes || []
  const label = (key) => nodes.find((n) => n.id === key)?.name || key
  const choices = (workflow.data?.connections || [])
    .filter((c) => c.source_state_key === state)
    .map((c) => ({
      value: c.target_state_key,
      label: label(c.target_state_key),
      action: c.transition_id,
    }))
  return {
    title: item.name,
    state,
    label: label(state),
    choices,
    suggested: status.is_archived_state ? '已完成' : status.is_init_state ? '待开始' : undefined,
    write: (value) => {
      const transition = choices.find((c) => c.value === value)
      if (!transition) throw new Error('当前工作流没有通往目标状态的转换。')
      return request(base + '/workflow/' + type + '/' + number + '/node/state_change', headers, {
        transition_id: transition.action,
      })
    },
  }
}

export async function syncState(read, expected, target) {
  const current = await read()
  if (target === undefined || target === current.state) {
    const { write, ...publicState } = current
    return publicState
  }
  if (current.state !== expected)
    throw new Error('远端状态已变为「' + current.label + '」，请先读取远端状态再同步。')
  if (
    typeof target !== 'string' ||
    !target.trim() ||
    target.length > 200 ||
    (!current.free && !current.choices.some((c) => c.value === target))
  )
    throw new Error('请选择当前工作流可用的目标状态。')
  await current.write(target)
  const confirmed = await read()
  if (confirmed.state !== target)
    throw new Error('平台已接收请求，但状态尚未确认。请重新读取远端状态。')
  const { write, ...result } = confirmed
  return result
}

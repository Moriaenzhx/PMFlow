import { buildArtifact, flowSteps, isDiagram, measure, readFlow } from './artifacts.ts'
import {
  artifactKinds,
  emptyFields,
  fieldLabels,
  type Artifact,
  type ArtifactKind,
  type Change,
  type Check,
  type Fields,
  type InsightKind,
  type Metric,
  type ProductSpace,
  type Requirement,
  type Schema,
  type Source,
  type SourceKind,
} from './types.ts'

export const uid = (prefix: string) => prefix + '-' + crypto.randomUUID()
export const stamp = () => new Date().toISOString()
export const last = <T>(items: T[]): T => items[items.length - 1]
export function createSpace(
  title: string,
  type = '企业软件',
  context = '',
  demo = false,
): ProductSpace {
  return {
    id: uid('space'),
    title: required(title, '产品名称'),
    at: stamp(),
    type,
    context,
    demo,
    sources: [],
    insights: [],
    requirements: [],
    schemas: [],
    artifacts: [],
    reviews: [],
    decisions: [],
    tasks: [],
    changes: [],
    releases: [],
    metrics: [],
    knowledge: [],
    runs: [],
  }
}
export function required(value: string, label: string) {
  const text = value.trim()
  if (!text) throw new Error('请填写' + label + '。')
  return text
}
export function get<T extends { id: string }>(items: T[], id: string): T {
  const item = items.find((row) => row.id === id)
  if (!item) throw new Error('记录已更新，请重新打开。')
  return item
}
export function decide(s: ProductSpace, targetId: string, title: string, body: string) {
  s.decisions.unshift({ id: uid('decision'), at: stamp(), title, body, targetId })
}
export function capture(
  s: ProductSpace,
  title: string,
  body: string,
  kind: SourceKind,
  file?: Source['file'],
) {
  const source: Source = {
    id: uid('source'),
    at: stamp(),
    title: required(title, '信息标题'),
    body: required(body, '原始内容'),
    kind,
    state: '待整理',
    file,
  }
  s.sources.unshift(source)
  return source
}
export function extract(s: ProductSpace, sourceId: string) {
  const src = get(s.sources, sourceId)
  const previous = s.insights.find((i) => i.sourceId === sourceId)
  if (previous) return previous
  const kind: InsightKind = /报错|崩溃|故障/.test(src.body)
    ? '产品缺陷'
    : /阻塞|延期/.test(src.body)
      ? '风险事项'
      : /必须|仅允许/.test(src.body)
        ? '业务规则'
        : '新需求'
  const insight = {
    id: uid('insight'),
    at: stamp(),
    title: src.title,
    sourceId,
    kind,
    evidence: src.body.slice(0, 800),
    question: '使用场景、影响范围和成功标准是否已经与提出方确认？',
  }
  s.insights.unshift(insight)
  src.state = '待确认'
  return insight
}
export function newRequirement(title: string, problem: string, goal = ''): Requirement {
  return {
    id: uid('req'),
    at: stamp(),
    title: required(title, '需求标题'),
    problem: required(problem, '问题描述'),
    goal,
    constraints: '',
    options: '',
    method: 'JTBD',
    analysis: '',
    phase: '需求分析',
    priority: 'P2',
  }
}
export function routeInsight(
  s: ProductSpace,
  sourceId: string,
  title: string,
  kind: InsightKind,
  note: string,
) {
  const src = get(s.sources, sourceId)
  if (src.state === '已归档') throw new Error('这条信息已经完成分流。')
  const i = extract(s, sourceId)
  i.title = required(title, '提炼标题')
  i.kind = kind
  i.question = note
  src.state = '已归档'
  if (kind === '业务规则' || kind === '已确认决策') {
    s.knowledge.unshift({
      id: uid('kb'),
      at: stamp(),
      title: i.title,
      kind: kind === '业务规则' ? '业务规则' : '决策记录',
      body: i.evidence,
      refIds: [src.id],
    })
    if (kind === '已确认决策') decide(s, src.id, i.title, i.evidence)
  } else if (kind === '待办事项' || kind === '风险事项' || kind === '待确认问题') {
    s.tasks.unshift({
      id: uid('task'),
      at: stamp(),
      title: i.title,
      sourceId,
      state: kind === '风险事项' ? '受阻' : '待开始',
      note: i.evidence,
    })
  } else {
    s.requirements.unshift({
      ...newRequirement(i.title, i.evidence),
      insightId: i.id,
      sourceId,
      constraints: note,
    })
  }
}
export const skills = [
  {
    name: 'JTBD',
    purpose: '澄清用户场景与期望结果',
    input: '原始诉求、用户角色与使用场景',
    steps: ['描述触发任务的情境', '记录用户想完成的工作', '定义可观察的结果'],
    output: '当……时，我希望……，从而……',
    check: '场景与结果均可回溯到原始信息。',
  },
  {
    name: '5 Whys',
    purpose: '追溯反复出现的问题',
    input: '可复现的问题与事实证据',
    steps: ['从已观察的问题开始', '逐层追问原因并引用证据', '标出仍需验证的假设'],
    output: '现象 → 原因 → 可验证的根因',
    check: '每层原因都有证据或待验证标记。',
  },
  {
    name: '方案比较',
    purpose: '权衡收益、约束与实施成本',
    input: '目标、至少两条可选路径',
    steps: ['列出备选方案', '比较价值、成本与风险', '给出取舍依据'],
    output: '备选方案 / 比较维度 / 建议',
    check: '建议包含取舍依据与未决问题。',
  },
] as const
export function analysisDraft(req: Requirement, method: string) {
  const skill = skills.find((s) => s.name === method) || skills[0]
  return [
    '已知问题：' + req.problem,
    '目标：' + (req.goal || '待确认'),
    ...skill.steps.map((step, i) => i + 1 + '. ' + step + '：待补充'),
    '质量检查：' + skill.check,
  ].join('\n')
}
export function confirmRequirement(s: ProductSpace, reqId: string) {
  const req = get(s.requirements, reqId)
  if (req.phase !== '需求分析') throw new Error('需求已确认。')
  required(req.goal, '业务目标')
  req.phase = '方案设计'
  const schema: Schema = {
    id: uid('schema'),
    at: stamp(),
    title: req.title,
    reqId,
    versions: [{ at: stamp(), version: 1, fields: emptyFields() }],
  }
  s.schemas.unshift(schema)
  decide(s, req.id, '确认需求并进入方案设计', req.goal)
  return schema
}
export function generate(s: ProductSpace, reqId: string, kinds: ArtifactKind[]) {
  const req = get(s.requirements, reqId)
  const schema = s.schemas.find((row) => row.reqId === reqId)
  if (!schema) throw new Error('请先确认需求。')
  const v = last(schema.versions)
  for (const kind of kinds) {
    if (!artifactKinds.includes(kind) || s.artifacts.some((a) => a.reqId === reqId && a.kind === kind))
      continue
    s.artifacts.push({
      id: uid('artifact'),
      at: stamp(),
      title: req.title + ' · ' + kind,
      schemaId: schema.id,
      reqId,
      kind,
      versions: [
        { at: stamp(), version: 1, schemaVersion: v.version, body: buildArtifact(kind, req, v.fields) },
      ],
    })
  }
}
export function editArtifact(a: Artifact, body: string, expected: number) {
  const previous = last(a.versions)
  if (expected !== previous.version) throw new Error('交付物已经更新，请重新打开当前版本。')
  if (body === previous.body) return
  required(body, '交付物内容')
  if (isDiagram(a.kind)) readFlow(body)
  a.versions.push({
    at: stamp(),
    version: expected + 1,
    schemaVersion: previous.schemaVersion,
    body,
    manual: true,
  })
  a.at = stamp()
}
export function propose(s: ProductSpace, schemaId: string, fields: Fields, reason: string) {
  const schema = get(s.schemas, schemaId)
  const req = get(s.requirements, schema.reqId)
  if (['已上线', '已复盘'].includes(req.phase))
    throw new Error('已发布方案已归档。可为下一版本创建需求。')
  const current = last(schema.versions)
  if (
    !Object.keys(fieldLabels).some(
      (k) => fields[k as keyof Fields] !== current.fields[k as keyof Fields],
    )
  )
    throw new Error('请先修改至少一个方案字段。')
  const change: Change = {
    id: uid('change'),
    at: stamp(),
    title: req.title + ' · 方案变更',
    reqId: req.id,
    schemaId,
    base: current.version,
    fields: { ...fields },
    reason: required(reason, '变更说明'),
    state: '待确认',
    artifactVersions: Object.fromEntries(
      s.artifacts.filter((a) => a.schemaId === schemaId).map((a) => [a.id, last(a.versions).version]),
    ),
  }
  s.changes.unshift(change)
  return change
}
export function impacts(s: ProductSpace, change: Change) {
  const req = get(s.requirements, change.reqId)
  const schema = get(s.schemas, change.schemaId)
  const base = schema.versions.find((v) => v.version === change.base)!
  return s.artifacts
    .filter((a) => a.schemaId === schema.id)
    .map((artifact) => {
      const previous = last(artifact.versions)
      const generated = buildArtifact(artifact.kind, req, change.fields)
      const affected = buildArtifact(artifact.kind, req, base.fields) !== generated
      return { artifact, previous, affected, proposed: affected ? generated : previous.body }
    })
}
export function applyChange(s: ProductSpace, id: string, overrides: Record<string, string> = {}) {
  const change = get(s.changes, id)
  const schema = get(s.schemas, change.schemaId)
  const req = get(s.requirements, schema.reqId)
  if (
    change.state !== '待确认' ||
    last(schema.versions).version !== change.base ||
    ['已上线', '已复盘'].includes(req.phase)
  )
    throw new Error('方案基线已变化，请退回这条变更并基于最新版本重新提交。')
  const affected = impacts(s, change)
  for (const { artifact, previous, proposed, affected: changed } of affected) {
    if (change.artifactVersions[artifact.id] !== previous.version)
      throw new Error('交付物版本已变化，请基于最新版本重新提交变更。')
    if (changed && previous.manual && !Object.hasOwn(overrides, artifact.id))
      throw new Error('请确认人工编辑过的交付物合并结果。')
    if (isDiagram(artifact.kind)) readFlow(overrides[artifact.id] ?? proposed)
  }
  const version = change.base + 1
  schema.versions.push({ version, at: stamp(), fields: { ...change.fields } })
  for (const { artifact, previous, proposed, affected: changed } of affected) {
    const body = overrides[artifact.id] ?? proposed
    artifact.versions.push({
      version: previous.version + 1,
      schemaVersion: version,
      at: stamp(),
      body,
      manual: changed ? body !== proposed : previous.manual,
    })
    artifact.at = stamp()
  }
  change.state = '已应用'
  if (req.phase === '交付中') req.phase = '方案评审'
  decide(s, req.id, '确认方案变更 · v' + version, change.reason)
}
export function checks(s: ProductSpace, reqId: string): Check[] {
  const req = get(s.requirements, reqId)
  const schema = s.schemas.find((v) => v.reqId === reqId)
  if (!schema) return []
  const { fields: f, version } = last(schema.versions)
  const arts = s.artifacts.filter((a) => a.reqId === reqId)
  const defined = (v: string) => Boolean(v.trim()) && !/^(待确认|待补充|待定)[。.]?$/.test(v.trim())
  const items: [string, boolean, string][] = [
    ['业务目标', defined(req.goal), '补充可观察的业务目标。'],
    ['核心流程与状态', flowSteps(f.flow).length > 1 && defined(f.states), '补充流程步骤与状态流转。'],
    ['用户角色与权限', defined(f.roles) && defined(f.permissions), '明确角色及其可访问的数据范围。'],
    ['异常处理', defined(f.exceptions), '定义失败后的重试、提示与人工处理方式。'],
    ['指标口径', defined(f.metrics), '明确指标、单位及统计范围。'],
    ['验收条件', defined(f.acceptance), '补充可测试的验收条件。'],
    [
      '交付物版本',
      arts.length > 0 && arts.every((a) => last(a.versions).schemaVersion === version),
      '至少生成一项与当前方案版本一致的交付物。',
    ],
  ]
  for (const a of arts.filter((a) => isDiagram(a.kind))) {
    const graph = readFlow(last(a.versions).body)
    const visited = new Set(graph.nodes[0] ? [graph.nodes[0].id] : [])
    for (let i = 0; i < graph.nodes.length; i++)
      for (const [from, to] of graph.edges) if (visited.has(from)) visited.add(to)
    items.push([
      a.kind === '状态机图' ? '状态节点连通性' : '流程节点连通性',
      graph.nodes.length > 0 && visited.size === graph.nodes.length,
      '检查起点、孤立节点与连线方向。',
    ])
  }
  return items.map(([label, ok, detail]) => ({ label, ok, detail: ok ? '通过结构检查' : detail }))
}
export function submitReview(s: ProductSpace, reqId: string) {
  const req = get(s.requirements, reqId)
  if (req.phase !== '方案设计') throw new Error('当前阶段无法提交评审。')
  if (!s.artifacts.some((a) => a.reqId === reqId)) throw new Error('请先选择并生成交付物。')
  req.phase = '方案评审'
}
export function approveReview(s: ProductSpace, reqId: string, note: string) {
  const req = get(s.requirements, reqId)
  if (req.phase !== '方案评审') throw new Error('当前方案尚未提交评审。')
  if (s.changes.some((c) => c.reqId === reqId && c.state === '待确认'))
    throw new Error('请先处理该方案的待确认变更。')
  const result = checks(s, req.id)
  if (result.some((c) => !c.ok)) required(note, '未决项的处理决定')
  const version = last(s.schemas.find((v) => v.reqId === reqId)!.versions).version
  s.reviews.unshift({
    id: uid('review'),
    at: stamp(),
    title: req.title + ' · 评审',
    reqId,
    schemaVersion: version,
    checks: result,
    note,
  })
  req.phase = '交付中'
  decide(s, reqId, '方案评审通过 · v' + version, note || '结构检查已通过，产品经理确认进入交付。')
  if (!s.tasks.some((t) => t.reqId === reqId)) {
    for (const label of ['实现核心业务流程', '完成验收清单核对'])
      s.tasks.push({ id: uid('task'), at: stamp(), title: label, reqId, state: '待开始', note: '' })
  }
}
export function publish(s: ProductSpace, reqId: string, version: string, note: string) {
  const req = get(s.requirements, reqId)
  if (req.phase !== '交付中') throw new Error('请先完成方案评审。')
  if (s.changes.some((c) => c.reqId === reqId && c.state === '待确认'))
    throw new Error('请先处理待确认变更。')
  if (s.tasks.some((t) => t.reqId === reqId && t.state !== '已完成'))
    required(note, '未完成任务的上线决定')
  const release = {
    id: uid('release'),
    at: stamp(),
    title: req.title,
    reqId,
    version: required(version, '发布版本'),
    note,
  }
  s.releases.unshift(release)
  req.phase = '已上线'
  decide(s, reqId, '确认上线 · ' + version, note || '交付任务已完成。')
  return release
}
export type MetricInput = Omit<Metric, 'id' | 'at' | 'releaseId' | 'history'>
export function addMetrics(s: ProductSpace, releaseId: string, rows: MetricInput[]) {
  const release = get(s.releases, releaseId)
  if (get(s.requirements, release.reqId).phase === '已复盘')
    throw new Error('该版本的效果数据已经归档。')
  const checked = rows.map((row) => {
    const title = required(row.title, '指标名称')
    if (
      ![row.baseline, row.target, ...(row.actual === null ? [] : [row.actual])].every(Number.isFinite)
    )
      throw new Error('指标值必须是有限数值。')
    if (row.actual !== null) required(row.evidence, '实测数据来源')
    return { ...row, title, id: uid('metric'), at: stamp(), releaseId }
  })
  if (new Set(checked.map((m) => m.title)).size !== checked.length)
    throw new Error('本次导入包含重名指标，请核对后再试。')
  for (const row of checked) {
    const previous = s.metrics.find((m) => m.releaseId === releaseId && m.title === row.title)
    if (!previous) {
      s.metrics.unshift(row)
      continue
    }
    const { baseline, target, actual, unit, direction, evidence, at } = previous
    const values = { baseline, target, actual, unit, direction, evidence }
    if (Object.entries(values).every(([key, value]) => row[key as keyof MetricInput] === value))
      continue
    previous.history = [...(previous.history || []), { ...values, at }]
    Object.assign(previous, row, { id: previous.id })
  }
}
export function retroText(s: ProductSpace, releaseId: string) {
  const release = get(s.releases, releaseId)
  const metrics = s.metrics.filter((m) => m.releaseId === releaseId)
  return [
    '版本：' + release.title + ' ' + release.version,
    '效果验证',
    ...(metrics.length
      ? metrics.map((m) => {
          const result = measure(m.baseline, m.target, m.actual, m.direction === '下降')
          return (
            '• ' +
            m.title +
            '：基线 ' +
            m.baseline +
            m.unit +
            '，目标 ' +
            m.target +
            m.unit +
            '，实测 ' +
            (m.actual === null ? '未录入' : m.actual + m.unit) +
            '（' +
            result.status +
            '）。' +
            (m.evidence ? '来源：' + m.evidence : '')
          )
        })
      : ['尚无实测数据，效果未验证。']),
    '决策记录',
    ...s.decisions
      .filter((d) => d.targetId === release.reqId)
      .map((d) => '• ' + d.title + '。' + d.body),
  ].join('\n')
}
export function archiveRetro(s: ProductSpace, releaseId: string, body: string) {
  const release = get(s.releases, releaseId)
  const req = get(s.requirements, release.reqId)
  if (req.phase === '已复盘') throw new Error('该版本已经归档。')
  const refs = [
    releaseId,
    req.id,
    ...s.metrics.filter((m) => m.releaseId === releaseId).map((m) => m.id),
    ...s.artifacts.filter((a) => a.reqId === req.id).map((a) => a.id),
  ]
  if (req.sourceId) refs.push(req.sourceId)
  s.knowledge.unshift({
    id: uid('kb'),
    at: stamp(),
    title: req.title + ' · 上线复盘',
    kind: '复盘记录',
    body: required(body, '复盘结论'),
    refIds: refs,
  })
  req.phase = '已复盘'
}

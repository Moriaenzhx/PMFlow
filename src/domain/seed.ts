import {
  applyChange,
  approveReview,
  capture,
  confirmRequirement,
  createSpace,
  extract,
  generate,
  last,
  newRequirement,
  propose,
  publish,
  routeInsight,
  submitReview,
} from './engine.ts'
import { defaultSettings, type Fields, type SourceKind, type Workspace } from './types.ts'

const ago = (days: number, hours = 9) => {
  const d = new Date()
  d.setDate(d.getDate() - days)
  d.setHours(hours, 0, 0, 0)
  return d.toISOString()
}
export function upgradeStudio(workspace: Workspace): Workspace {
  if (workspace.studioVersion) return workspace
  const upgraded = structuredClone(workspace)
  const active = upgraded.spaces.find((s) => s.id === upgraded.activeId)
  if (active?.demo && active.title === 'Atlas 产品空间') {
    const sample = initialWorkspace()
    upgraded.spaces.push(...sample.spaces)
    upgraded.activeId = sample.activeId
  }
  upgraded.studioVersion = 1
  return upgraded
}
export function initialWorkspace(): Workspace {
  const s = createSpace(
    '企业设备管理平台',
    '企业软件',
    '为企业运营团队提供设备台账、跨部门数据对账和月度报表管理。当前目标是减少重复操作，让关键业务决策有据可查。',
    true,
  )
  const reportSource = capture(
    s,
    '运营例会 · 月报制作耗时',
    '每个月要花三天时间人工整理各部门的数据，希望自动生成月度报表，并保留人工核对与导出环节。',
    '会议纪要',
  )
  extract(s, reportSource.id)
  routeInsight(
    s,
    reportSource.id,
    '按月导出对账结果',
    '新需求',
    '统计口径、权限范围、异常处理需与业务方确认。',
  )
  const report = s.requirements[0]
  Object.assign(report, {
    code: 'REQ-024',
    requester: '运营部',
    iteration: 'V3.2',
    priority: 'P0',
    problem:
      '运营人员每月需要从多个系统手工整理设备对账数据，平均耗时 24 小时，且容易出现统计口径不一致的问题。',
    summary:
      '本需求旨在提供“按月自动生成对账结果”的能力，降低数据整理时间至 2 小时以内，并确保数据口径统一、结果可追溯。',
    goal: '将月度对账报表的人工处理时长从 24 小时降低至 ≤ 2 小时；\n统一各部门的统计口径，提升数据准确性；\n提供可配置、可复用的报表生成方案。',
    constraints:
      '支持按月生成设备对账报表；\n支持统计规则配置（时间范围、部门、设备类型等）；\n支持报表下载（Excel / CSV）；\n提供生成记录与结果查看。',
    exclusions:
      '自定义报表模板（后续迭代）；\n多维度分析与可视化（后续迭代）；\n跨系统自动校验（调研中）。',
    stepRoles: ['运营人员', '运营人员 / 系统', '系统', '系统', '运营人员'],
    nonfunctional: '导出结果保留统计规则和生成时间，支持按批次追溯。',
  })
  const schema = confirmRequirement(s, report.id)
  const reportFields: Fields = {
    roles: '运营专员\n部门主管',
    objects: '月度报表\n部门数据',
    flow: '配置统计规则\n触发生成任务\n系统汇总数据\n生成对账报表\n查看与下载',
    modules: '报表配置\n自动生成\n结果下载',
    states: '待生成 → 生成中 → 待核对 → 已导出',
    rules: '按自然月聚合已确认的业务数据。',
    interactions:
      '选择统计周期、部门范围、设备类型等参数\n手动触发或按计划自动执行\n合并各部门设备记录并核对差异\n按当前规则生成对账结果\n预览结果并下载选定格式',
    permissions: '',
    data: 'period | YYYY-MM | 对账月份 | 必填，自然月\ndepartment_id | string | 部门标识 | 关联部门\nrecord_count | integer | 记录数 | 非负整数\namount | decimal | 汇总值 | 保留两位小数',
    exceptions: '',
    acceptance: '运营专员可选择月份并生成该月报表。\n导出数据与已核对的预览内容一致。',
    metrics: '',
  }
  applyChange(s, propose(s, schema.id, reportFields, '建立月报自动化初版方案。').id)
  generate(s, report.id, ['PRD', '业务流程图', '交互原型', '验收清单', '状态机图'])
  const device = newRequirement(
    '设备管理权限分级',
    '设备管理员和部门主管可见的设备范围需要区分。',
    '按职责分配设备操作权限。',
  )
  s.requirements.push(device)
  const ds = confirmRequirement(s, device.id)
  const deviceFields: Fields = {
    roles: '设备管理员\n部门主管',
    objects: '设备、部门',
    flow: '选择设备\n校验权限\n保存设置',
    modules: '设备管理',
    states: '待分配 → 已分配',
    rules: '变更记录需留存。',
    interactions: '选择负责人并确认。',
    permissions: '管理员管理全部设备。',
    data: '设备编号、所属部门',
    exceptions: '无权限时展示申请入口。',
    acceptance: '越权操作被拒绝。',
    metrics: '越权操作次数，按周统计。',
  }
  applyChange(s, propose(s, ds.id, deviceFields, '建立设备权限方案。').id)
  generate(s, device.id, ['PRD'])
  submitReview(s, device.id)
  approveReview(s, device.id, '设备负责人确认。')
  const dc = propose(
    s,
    ds.id,
    { ...deviceFields, permissions: '设备管理员管理全部设备，部门主管仅管理本部门设备。' },
    '业务方提出增加部门主管的可见范围限制。',
  )
  dc.title = '设备管理权限范围调整'
  s.tasks
    .filter((t) => t.reqId === device.id)
    .forEach((t) => {
      t.state = '进行中'
    })
  s.tasks.unshift({
    id: 'task-api',
    at: ago(1),
    reqId: device.id,
    title: '数据接口联调',
    state: '受阻',
    note: '接口字段映射待数据团队确认，联调时间需要重新对齐。',
  })
  const handover = newRequirement(
    '简化设备交接登记',
    '设备跨部门交接时，移交双方需要重复填写设备编号、位置和接收人。',
    '将单次设备交接登记时间从 12 分钟降至 6 分钟以内。',
  )
  s.requirements.push(handover)
  const handoverSchema = confirmRequirement(s, handover.id)
  const handoverFields: Fields = {
    roles: '资产专员\n设备接收人',
    objects: '设备台账\n交接记录',
    flow: '选择设备\n核对交接单\n确认接收',
    modules: '交接登记',
    states: '待移交 → 待接收 → 已交接',
    rules: '接收确认后更新设备归属，并保留原归属与交接时间。',
    interactions: '从台账选择设备，核对接收部门与位置，确认交接。',
    permissions: '资产专员登记移交，指定接收人确认接收。',
    data: 'asset_id | string | 设备编号 | 必填\nreceived_at | datetime | 接收时间 | 确认后记录',
    exceptions: '设备已移交或记录过期时提示重新核对。',
    acceptance: '交接后设备归属与接收部门一致，记录可追溯。',
    metrics: '自开始登记到接收确认的平均耗时，单位为分钟。',
  }
  applyChange(s, propose(s, handoverSchema.id, handoverFields, '确认设备交接登记规则。').id)
  generate(s, handover.id, ['PRD'])
  submitReview(s, handover.id)
  approveReview(s, handover.id, '资产管理组已核对交接流程。')
  s.tasks
    .filter((t) => t.reqId === handover.id)
    .forEach((t) => {
      t.state = '已完成'
    })
  const rel = publish(s, handover.id, 'v2.0', '完成移交登记及接收确认验收。')
  rel.at = ago(7)
  s.metrics.push({
    id: 'metric-handover',
    at: ago(1),
    title: '设备交接登记耗时',
    releaseId: rel.id,
    direction: '下降',
    unit: '分钟',
    baseline: 12,
    target: 6,
    actual: 5,
    evidence: '示例数据 · 设备交接登记用时抽样',
  })
  const incoming: [string, SourceKind, string][] = [
    [
      '移动端筛选条件的保留',
      '用户反馈',
      '每次返回任务列表都要重新选择负责人，希望保留上一次的筛选条件。',
    ],
    ['报表导出格式访谈', '会议纪要', '运营团队希望导出的报表保留表头和统计周期，方便按月归档。'],
    ['部门数据同步延迟', '工单记录', '财务部门反映周一上午同步时间偏长，需要确认同步队列状态。'],
    ['客户成功周会记录', '会议纪要', '客户成功团队希望看见尚未完成首次配置的团队名单。'],
    ['标签管理交互观察', '竞品资料', '在访谈中观察到用户会用标签快速组织跨部门任务。'],
    ['设备交接状态反馈', '用户反馈', '资产专员希望在台账中看到设备是否已由接收部门确认。'],
    ['批量调整负责人', '临时想法', '季度调整时可以先预览变更的设备和负责人清单。'],
    ['月度活跃口径说明', '业务文档', '活跃团队统计仅包含当月至少创建一次任务的团队。'],
  ]
  incoming.forEach(([title, kind, text], i) => {
    capture(s, title, text, kind).at = ago(i % 3, 10 + i)
  })
  const pending = capture(
    s,
    '工单反馈 · 批量导入校验',
    '批量导入失败后，希望看到每一行错误的原因。',
    '工单记录',
  )
  extract(s, pending.id)
  s.tasks.unshift({
    id: 'task-events',
    title: '上线埋点口径核对',
    at: ago(1),
    state: '受阻',
    note: '等待数据团队确认活跃团队口径。',
  })
  s.tasks.push(
    ...['整理客户访谈纪要', '核对设备数据字典', '梳理运营反馈'].map((title, i) => ({
      id: 'task-active-' + i,
      title,
      at: ago(1),
      state: '进行中' as const,
      note: '',
    })),
  )
  s.responsibilities = [
    {
      id: 'role-ops',
      role: '运营人员',
      owner: '运营部',
      authority: '配置统计规则，核对并下载对账结果。',
    },
    {
      id: 'role-pm',
      role: '产品负责人',
      owner: '产品组',
      authority: '确认需求、方案变更、评审与发布。',
    },
  ]
  s.knowledge.push(
    {
      id: 'kb-calendar',
      title: '自然月报表统计规范',
      kind: '业务规则',
      at: ago(3),
      body: '报表按自然月归档。每份导出文件都需要注明统计月份和数据来源，便于后续核对。',
      refIds: [reportSource.id, report.id],
    },
    {
      id: 'kb-handover',
      title: '设备交接记录保留规则',
      kind: '业务规则',
      at: ago(4),
      body: last(handoverSchema.versions).fields.rules,
      refIds: [handover.id],
    },
  )
  s.knowledge.push(
    {
      id: 'kb-report-guide',
      title: '企业报表设计规范（通用）',
      kind: '业务规则',
      body: '报表需注明数据范围、统计周期、数据来源和生成批次，异常结果应提供可追溯的原因。',
      refIds: [report.id],
      at: ago(2),
    },
    {
      id: 'kb-review-guide',
      title: '数据对账场景常见问题清单',
      kind: '方法笔记',
      body: '评审时核对跨月边界、迟到数据、部门权限、失败重试及导出一致性。',
      refIds: [report.id],
      at: ago(3),
    },
    {
      id: 'kb-report-case',
      title: '历史案例：设备对账 V2.0 方案',
      kind: '方法笔记',
      body: '示例历史案例：运营人员逐部门收集设备表后手工核对，保留按批次回查的约定。',
      refIds: [report.id, reportSource.id],
      at: ago(6),
    },
  )
  s.artifacts.forEach((a, i) => {
    a.at = new Date(Date.now() - (i + 1) * 31 * 60000).toISOString()
    last(a.versions).at = a.at
  })
  return {
    format: 1,
    studioVersion: 1,
    activeId: s.id,
    spaces: [
      s,
      createSpace('用户运营平台', '互联网产品', '用户运营与反馈分析示例。', true),
      createSpace('AI 助手平台', 'AI 产品', '助手能力与产品体验示例。', true),
    ],
    settings: structuredClone(defaultSettings),
  }
}

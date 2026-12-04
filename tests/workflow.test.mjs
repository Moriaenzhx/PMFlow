import assert from 'node:assert/strict'
import test from 'node:test'
import { initialWorkspace, upgradeStudio } from '../src/domain/seed.ts'
import {
  addMetrics,
  applyChange,
  approveReview,
  archiveRetro,
  capture,
  checks,
  confirmRequirement,
  createSpace,
  editArtifact,
  extract,
  generate,
  get,
  impacts,
  last,
  propose,
  publish,
  retroText,
  routeInsight,
  submitReview,
} from '../src/domain/engine.ts'
import { measure, readFlow } from '../src/domain/artifacts.ts'
import { parseMetricsCSV } from '../src/domain/csv.ts'
import { openStore } from '../desktop/store.mjs'
import { runnerArgs } from '../desktop/runners.mjs'

test('studio upgrade keeps old and custom workspaces and seeds the new sample exactly once', () => {
  const current = initialWorkspace()
  const old = createSpace('Atlas 产品空间', '企业软件', '旧示例', true)
  capture(old, '旧资料', '保留现有记录', '会议纪要')
  const original = { ...current, studioVersion: undefined, activeId: old.id, spaces: [old] }
  const upgraded = upgradeStudio(original)
  assert.deepEqual(upgraded.spaces[0], old)
  assert.equal(original.spaces.length, 1)
  assert.equal(upgraded.spaces.find((s) => s.id === upgraded.activeId).requirements[0].code, 'REQ-024')
  assert.equal(upgradeStudio(upgraded), upgraded)
  const custom = createSpace('实际工作')
  const mine = upgradeStudio({ ...original, spaces: [old, custom], activeId: custom.id })
  assert.equal(mine.activeId, custom.id)
  assert.deepEqual(mine.spaces, [old, custom])
})

test('a new product can move from sourced feedback to an approved retrospective', () => {
  const space = createSpace('测试产品')
  const source = capture(space, '报表反馈', '运营人员希望按月汇总报表。', '用户反馈')
  assert.equal(extract(space, source.id).id, extract(space, source.id).id)
  assert.equal(space.requirements.length, 0)
  routeInsight(space, source.id, '月报', '新需求', '统计口径需确认')
  assert.throws(() => routeInsight(space, source.id, '月报', '新需求', ''))
  const req = space.requirements[0]
  assert.equal(req.sourceId, source.id)
  assert.throws(() => confirmRequirement(space, req.id), /业务目标/)
  req.goal = '将报表耗时降到 2 小时。'
  const schema = confirmRequirement(space, req.id)
  const fields = {
    ...last(schema.versions).fields,
    flow: '选择周期\n汇总数据\n导出结果',
    roles: '运营人员',
    states: '待生成 → 已生成',
    permissions: '仅本部门可见',
    exceptions: '失败时可重试',
    acceptance: '导出数据等于已核对的汇总值',
    metrics: '月报制作耗时，小时',
  }
  const change = propose(space, schema.id, fields, '定义月报流程')
  assert.equal(last(schema.versions).fields.flow, '')
  applyChange(space, change.id)
  generate(space, req.id, ['PRD', '业务流程图', '交互原型', '验收清单'])
  assert.equal(space.artifacts.length, 4)
  assert.ok(checks(space, req.id).every((c) => c.ok))
  assert.equal(readFlow(last(space.artifacts[1].versions).body).nodes.length, 3)
  submitReview(space, req.id)
  approveReview(space, req.id, '产品经理确认。')
  assert.equal(space.tasks.length, 2)
  assert.throws(() => publish(space, req.id, 'v1', ''), /上线决定/)
  space.tasks.forEach((t) => {
    t.state = '已完成'
  })
  const release = publish(space, req.id, 'v1', '')
  assert.match(retroText(space, release.id), /未验证/)
  const rows = parseMetricsCSV('指标,单位,方向,基线,目标,实际,来源\n报表耗时,h,下降,24,2,1.5,时间记录')
  addMetrics(space, release.id, rows)
  assert.equal(measure(24, 2, 1.5, true).improvement, 93.75)
  archiveRetro(space, release.id, retroText(space, release.id))
  assert.equal(req.phase, '已复盘')
  assert.ok(
    [source.id, req.id, release.id, space.metrics[0].id, space.artifacts[0].id].every((id) =>
      space.knowledge[0].refIds.includes(id),
    ),
  )
  assert.throws(() => archiveRetro(space, release.id, 'again'))
})
test('versioned changes show manual conflicts and reject stale baselines', () => {
  const s = initialWorkspace().spaces[0],
    req = s.requirements.find((r) => r.code === 'REQ-024'),
    schema = s.schemas.find((v) => v.reqId === req.id),
    prd = s.artifacts.find((a) => a.schemaId === schema.id && a.kind === 'PRD')
  const current = last(prd.versions)
  editArtifact(prd, current.body + '\n人工注释', current.version)
  const v = last(schema.versions),
    fields = { ...v.fields, permissions: '部门内访问' }
  const a = propose(s, schema.id, fields, '明确权限'),
    b = propose(s, schema.id, { ...fields, exceptions: '重试一次' }, '增加重试')
  assert.throws(() => applyChange(s, a.id), /合并/)
  assert.equal(last(schema.versions).version, v.version)
  const merged = impacts(s, a).find((c) => c.artifact.id === prd.id).proposed + '\n人工注释'
  applyChange(s, a.id, { [prd.id]: merged })
  assert.equal(last(prd.versions).body, merged)
  assert.ok(
    s.artifacts
      .filter((x) => x.schemaId === schema.id)
      .every((x) => last(x.versions).schemaVersion === v.version + 1),
  )
  assert.throws(() => applyChange(s, b.id), /基线/)
})
test('task and rule insights are routed without creating requirements', () => {
  const s = createSpace('独立任务')
  for (const kind of ['风险事项', '业务规则', '已确认决策']) {
    const source = capture(s, kind, '已核实的原始引用', '会议纪要')
    routeInsight(s, source.id, kind, kind, '')
  }
  assert.equal(s.requirements.length, 0)
  assert.equal(s.tasks[0].state, '受阻')
  assert.equal(s.knowledge.length, 2)
  assert.equal(s.decisions.length, 1)
})
test('invalid evidence and malformed CSV leave the whole metric import unchanged', () => {
  const s = initialWorkspace().spaces[0],
    n = s.metrics.length
  const header = '指标,单位,方向,基线,目标,实际,来源\n'
  assert.throws(() => parseMetricsCSV(header + '错误,h,下降,24,2,abc,表'))
  assert.throws(() => parseMetricsCSV(header + '"未关闭,h,下降,1,1,1,abc'))
  const rows = parseMetricsCSV(
    '\uFEFF' + header + '耗时,h,下降,24,2,0,"一月,样本"\r\n次指标,h,上升,0,1,,\r\n',
  )
  assert.equal(rows[0].actual, 0)
  assert.equal(rows[1].actual, null)
  assert.equal(measure(0, 1, null, false).status, '未验证')
  assert.equal(measure(0, 1, 1, false).improvement, null)
  assert.throws(
    () => addMetrics(s, s.releases[0].id, [rows[0], { ...rows[1], actual: 2, evidence: '' }]),
    /来源/,
  )
  assert.equal(s.metrics.length, n)
})
test('SQLite roundtrip preserves order, isolated Chinese search, and atomic revisions', () => {
  const store = openStore(':memory:')
  try {
    const data = initialWorkspace(),
      a = data.spaces[0],
      b = createSpace('独立空间')
    data.spaces.push(b)
    capture(b, '独立资料', '只在另一个空间', '临时想法')
    assert.equal(store.save(0, data), 1)
    assert.deepEqual(store.load().data, JSON.parse(JSON.stringify(data)))
    assert.ok(store.search(a.id, '报表').length)
    assert.ok(store.search(a.id, '自动化').length)
    assert.equal(store.search(a.id, '独立资料').length, 0)
    assert.equal(store.search(b.id, '独立资料').length, 1)
    assert.throws(() => store.save(0, data), /其他窗口/)
    const broken = structuredClone(data)
    broken.spaces[0].tasks.push(broken.spaces[0].tasks[0])
    assert.throws(() => store.save(1, broken))
    assert.equal(store.load().revision, 1)
    assert.equal(store.search(b.id, '独立资料').length, 1)
  } finally {
    store.close()
  }
})
test('runner arguments use stdin, fixed commands and selected model identifiers', () => {
  const args = runnerArgs('codex', 'test-model', 'high')
  assert.equal(args.at(-1), '-')
  assert.ok(args.includes('--ephemeral'))
  assert.ok(args.includes('approval_policy="never"'))
  assert.ok(runnerArgs('claude', '', 'default').includes('--tools'))
  assert.throws(() => runnerArgs('other', '', 'default'))
  assert.throws(() => runnerArgs('codex', '--option', 'high'))
})

test('reimporting a metric preserves its references and records changed observations once', () => {
  const space = initialWorkspace().spaces[0]
  const release = space.releases[0]
  const csv = '指标,单位,方向,基线,目标,实际,来源\n测试指标,h,下降,24,2,,'
  const planned = parseMetricsCSV(csv)
  addMetrics(space, release.id, planned)
  const metric = space.metrics.find((m) => m.title === '测试指标')
  const observed = [{ ...planned[0], actual: 1.5, evidence: '验收样本' }]
  addMetrics(space, release.id, observed)
  addMetrics(space, release.id, observed)
  assert.equal(space.metrics.filter((m) => m.title === '测试指标').length, 1)
  assert.equal(get(space.metrics, metric.id).history.length, 1)
  assert.equal(metric.history[0].actual, null)
  assert.equal(metric.actual, 1.5)
})

import { Choice } from '../Choice'
import { TaskLink } from '../connections/TaskLink'
import { bridge, ErrorLine, message, useOperation } from '../connections/common'
import { attachTask, taskIdentity, type TaskBinding, type TaskRef } from '../domain/connections'
import {
  Check,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  GitPullRequest,
  ListTodo,
  Plus,
  Rocket,
  TriangleAlert,
} from 'lucide-react'
import { useState } from 'react'
import { get, publish, required, stamp, uid } from '../domain/engine'
import { workBrief } from '../domain/queries'
import { taskStates, type Requirement, type Task, type TaskState } from '../domain/types'
import { exportText, useApp } from '../state'
import { Badge, Button, Dialog, Empty, Field, Footer, Glyph, PageHead, RefLink, Tabs } from '../ui'
import { ChangeDialog, SchemaEditor } from './Changes'

export function DeliveryPage() {
  const { space, nav, go, edit, notify } = useApp(),
    [modal, setModal] = useState(''),
    [changeId, setChangeId] = useState(''),
    [editing, setEditing] = useState<Task | null>(null)
  const fromNav = space.changes.find((c) => c.id === nav.id),
    fromTask = space.tasks.find((t) => t.id === nav.id)
  const change = space.changes.find((c) => c.id === changeId) || fromNav
  const preset =
    nav.tab === '关联 Jira' ? 'jira' : nav.tab === '关联飞书项目' ? 'project' : undefined
  const req = space.requirements.find((r) => r.id === nav.id),
    tab = preset ? '执行任务' : nav.tab || '执行任务',
    filter = nav.filter || '全部'
  const tasks = space.tasks.filter(
    (t) => (!req || t.reqId === req.id) && (filter === '全部' || t.state === filter),
  )
  const schema = req && space.schemas.find((s) => s.reqId === req.id)
  function closeDetail() {
    setChangeId('')
    setEditing(null)
    if (fromNav || fromTask) go('delivery', undefined, filter, tab)
  }
  return (
    <div className="page">
      <PageHead
        title={req ? req.title : '交付跟进'}
        subtitle={req ? '交付工作区 · ' + req.phase : '跟踪执行进展、方案变更与上线决定。'}
        back={req ? () => go('delivery') : undefined}
      >
        <Button icon={FileText} onClick={() => setModal('weekly')}>
          生成周报
        </Button>
      </PageHead>
      {req && (
        <div className="actions">
          <RefLink id={req.id} label="查看需求" />
          {schema && <RefLink id={schema.id} label="查看方案" />}
          {schema && !['已上线', '已复盘'].includes(req.phase) && (
            <Button icon={GitPullRequest} onClick={() => setModal('change')}>
              申请变更
            </Button>
          )}
          {req.phase === '交付中' && (
            <Button variant="primary" icon={Rocket} onClick={() => setModal('release')}>
              确认上线
            </Button>
          )}
        </div>
      )}
      <Tabs
        items={['执行任务', '需求变更', '交付版本']}
        value={tab}
        change={(t) => go('delivery', req?.id, undefined, t)}
      />
      {tab === '执行任务' && (
        <>
          <div className="list-controls">
            <Choice
              options={['全部', ...taskStates]}
              aria-label="任务状态筛选"
              value={filter}
              onValueChange={(next) => go('delivery', req?.id, next, tab)}
            />
            <Button icon={Plus} onClick={() => setModal('new')}>
              添加任务
            </Button>
          </div>
          <div className="panel">
            {tasks.map((t) => (
              <button className="record-row" key={t.id} onClick={() => setEditing(t)}>
                <Glyph
                  icon={t.state === '受阻' ? TriangleAlert : ListTodo}
                  tone={t.state === '受阻' ? 'amber' : 'teal'}
                />
                <span className="record-copy">
                  <strong>{t.title}</strong>
                  <small>
                    {space.requirements.find((r) => r.id === t.reqId)?.title || '独立工作任务'}
                    {t.note ? ' · ' + t.note : ''}
                  </small>
                </span>
                <Badge
                  tone={t.state === '受阻' ? 'rose' : t.state === '已完成' ? 'green' : 'blue'}
                  dot
                >
                  {t.state}
                </Badge>
                <ChevronRight size={14} />
              </button>
            ))}
            {!tasks.length && <Empty title="没有符合条件的任务" icon={ListTodo} />}
          </div>
        </>
      )}
      {tab === '需求变更' && (
        <div className="panel">
          {space.changes
            .filter((c) => !req || c.reqId === req.id)
            .map((c) => (
              <button className="record-row" key={c.id} onClick={() => setChangeId(c.id)}>
                <Glyph icon={GitPullRequest} tone="purp" />
                <span className="record-copy">
                  <strong>{c.title}</strong>
                  <small>{c.reason}</small>
                </span>
                <Badge tone={c.state === '待确认' ? 'amber' : 'green'}>{c.state}</Badge>
                <ChevronRight size={14} />
              </button>
            ))}
          {!space.changes.filter((c) => !req || c.reqId === req.id).length && (
            <Empty title="尚无方案变更" />
          )}
        </div>
      )}
      {tab === '交付版本' && (
        <div className="panel">
          {space.requirements
            .filter(
              (r) => ['交付中', '已上线', '已复盘'].includes(r.phase) && (!req || req.id === r.id),
            )
            .map((r) => (
              <button
                key={r.id}
                className="record-row"
                onClick={() =>
                  r.phase === '交付中'
                    ? go('delivery', r.id)
                    : go('metrics', space.releases.find((rel) => rel.reqId === r.id)?.id)
                }
              >
                <Glyph icon={Rocket} />
                <span className="record-copy">
                  <strong>{r.title}</strong>
                  <small>
                    {space.tasks.filter((t) => t.reqId === r.id && t.state === '已完成').length} /{' '}
                    {space.tasks.filter((t) => t.reqId === r.id).length} 项任务完成
                  </small>
                </span>
                <Badge tone="blue">{r.phase}</Badge>
                <ChevronRight size={14} />
              </button>
            ))}
          {!space.requirements.some((r) => ['交付中', '已上线', '已复盘'].includes(r.phase)) && (
            <Empty title="评审通过的需求将在这里跟进" icon={Rocket} />
          )}
        </div>
      )}
      {(editing || fromTask || modal === 'new' || preset) && (
        <TaskDialog
          key={editing?.id || fromTask?.id || 'new'}
          task={editing || fromTask}
          preset={preset}
          reqId={req?.id}
          close={() => {
            setModal('')
            closeDetail()
            if (preset) go('delivery')
          }}
        />
      )}
      {change && <ChangeDialog key={change.id} change={change} close={closeDetail} />}
      {modal === 'change' && schema && (
        <SchemaEditor
          schema={schema}
          close={() => setModal('')}
          done={(id) => {
            setModal('')
            setChangeId(id)
          }}
        />
      )}
      {modal === 'release' && req && <ReleaseDialog req={req} close={() => setModal('')} />}
      {modal === 'weekly' && (
        <Dialog
          title="近七日工作周报"
          subtitle={space.title + ' · 根据当前工作记录汇总'}
          onClose={() => setModal('')}
          wide
        >
          <div className="form-body">
            <pre className="report-text">{workBrief(space)}</pre>
          </div>
          <Footer>
            <Button onClick={() => setModal('')}>关闭</Button>
            <Button
              icon={Download}
              variant="primary"
              onClick={async () => {
                try {
                  if (await exportText('PMFlow-工作周报.md', workBrief(space))) notify('周报已导出')
                } catch (e) {
                  notify(String(e), true)
                }
              }}
            >
              导出周报
            </Button>
          </Footer>
        </Dialog>
      )}
    </div>
  )
}
function TaskDialog({
  task,
  reqId,
  close,
  preset,
}: {
  task?: Task | null
  reqId?: string
  close: () => void
  preset?: TaskRef['provider']
}) {
  const { space, edit, go } = useApp(),
    [title, setTitle] = useState(task?.title || ''),
    [state, setState] = useState<TaskState>(task?.state || '待开始'),
    [note, setNote] = useState(task?.note || ''),
    [linked, setLinked] = useState(task?.reqId || reqId || '')
  const [taskId] = useState(() => task?.id || uid('task'))
  const [binding, setBinding] = useState<TaskBinding | undefined>(task?.external),
    op = useOperation()
  const [pendingLink, setPendingLink] = useState(false)
  async function save(sync: boolean) {
    const obj = {
      title: required(title, '任务名称'),
      state,
      note,
      reqId: linked || undefined,
      at: stamp(),
    }
    const target = binding?.mapping[state]
    if (sync && binding && target === undefined)
      throw new Error('请读取远端事项，并选择此状态对应的远端目标。也可以仅保存本地。')
    if (
      !(await edit(
        (s) => {
          let t = s.tasks.find((t) => t.id === taskId)
          if (!t) {
            t = { id: taskId, ...obj }
            s.tasks.unshift(t)
          } else Object.assign(t, obj)
          if (binding) attachTask(s, t, binding)
          else delete t.external
        },
        undefined,
        space.id,
      ))
    )
      return
    if (sync && binding && target !== undefined) {
      let confirmed
      try {
        confirmed = await bridge().connectorTask(space.id, binding, binding.baseline, target)
      } catch (e) {
        throw new Error('本地任务已保存。' + message(e))
      }
      if (
        !(await edit(
          (s) => {
            const t = get(s.tasks, taskId)
            if (
              !t.external ||
              taskIdentity(t.external) !== taskIdentity(binding) ||
              t.state !== state
            )
              throw new Error('本地关联已更新，请重新读取远端事项。')
            t.external.baseline = confirmed.state
          },
          '任务状态已同步',
          space.id,
        ))
      )
        return
    }
    close()
  }
  return (
    <Dialog
      title={task ? '更新交付任务' : '添加交付任务'}
      onClose={() => {
        if (!op.busy) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void op.run(() => save(!!binding))
        }}
      >
        <div className="form-body stack">
          <Field label="任务名称">
            <input autoFocus value={title} required onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="form-grid">
            <Field label="任务状态">
              <Choice
                options={taskStates}
                value={state}
                onValueChange={(next) => setState(next as TaskState)}
              />
            </Field>
            <Field label="关联需求">
              <Choice
                options={[
                  { value: '', label: '独立任务' },
                  ...space.requirements.map((r) => ({ value: r.id, label: r.title })),
                ]}
                value={linked}
                onValueChange={(next) => setLinked(next)}
              />
            </Field>
          </div>
          <Field label="进展或阻塞说明">
            <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {task?.sourceId && <RefLink id={task.sourceId} label="信息来源" />}
          <TaskLink
            preset={preset}
            binding={binding}
            change={setBinding}
            state={state}
            setState={setState}
            onPending={setPendingLink}
            onTitle={(s) => setTitle((old) => old || s)}
          />
          <ErrorLine text={op.error} />
          {task?.reqId && (
            <Button
              onClick={() => {
                close()
                go('delivery', task.reqId)
              }}
              icon={ClipboardList}
            >
              进入关联交付版本
            </Button>
          )}
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          {binding && (
            <Button
              disabled={op.busy || pendingLink}
              onClick={() => void op.run(() => save(false))}
            >
              仅保存本地
            </Button>
          )}
          <Button type="submit" variant="primary" icon={Check} disabled={op.busy || pendingLink}>
            {binding ? '保存并同步状态' : '保存任务'}
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
function ReleaseDialog({ req, close }: { req: Requirement; close: () => void }) {
  const { space, go, edit } = useApp(),
    [version, setVersion] = useState(''),
    [note, setNote] = useState('')
  const open = space.tasks.filter((t) => t.reqId === req.id && t.state !== '已完成')
  return (
    <Dialog title="确认上线" subtitle={req.title} onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          let id = ''
          if (
            await edit((s) => {
              id = publish(s, req.id, version, note).id
            }, '发布版本已保存')
          ) {
            close()
            go('metrics', id)
          }
        }}
      >
        <div className="form-body stack">
          <Field label="发布版本">
            <input
              autoFocus
              placeholder="例如 v1.0"
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </Field>
          {open.length > 0 && (
            <div className="hint">
              还有 {open.length} 项任务未完成：{open.map((t) => t.title).join('、')}。
            </div>
          )}
          <Field label={open.length ? '未完成任务的上线决定' : '上线说明（选填）'}>
            <textarea
              rows={4}
              required={!!open.length}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          <Button variant="primary" type="submit" icon={Rocket}>
            确认发布
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}

import { useState } from 'react'
import { Choice } from '../Choice'
import { Button, Field } from '../ui'
import { useApp } from '../state'
import {
  inferState,
  taskIdentity,
  type RemoteTask,
  type TaskBinding,
  type TaskRef,
} from '../domain/connections'
import { taskStates, type TaskState } from '../domain/types'
import { bridge, ErrorLine, useOperation } from './common'

const names = { bitable: '飞书多维表格', project: '飞书项目', jira: 'Jira Cloud' }
export function TaskLink({
  binding,
  change,
  state,
  setState,
  onTitle,
  preset,
  onPending,
}: {
  binding?: TaskBinding
  change: (b?: TaskBinding) => void
  state: TaskState
  setState: (s: TaskState) => void
  onTitle: (s: string) => void
  preset?: TaskRef['provider']
  onPending: (v: boolean) => void
}) {
  const { space } = useApp(),
    op = useOperation()
  const [ref, setRef] = useState<TaskRef>(
    binding || {
      provider: preset || 'project',
      link: '',
      titleField: '任务名称',
      statusField: '状态',
    },
  )
  const [remote, setRemote] = useState<RemoteTask | null>(null),
    [adopt, setAdopt] = useState<TaskState>(state)
  function revise(next: TaskRef) {
    setRef(next)
    setRemote(null)
    op.clear()
    onPending(!!next.link || !!binding)
  }
  async function read() {
    const result = await bridge().connectorTask(space.id, ref)
    const same = binding?.provider === ref.provider && taskIdentity(binding) === taskIdentity(ref)
    const mapping: TaskBinding['mapping'] = same ? { ...binding.mapping } : {}
    for (const c of result.choices) {
      const s = inferState(c.label)
      if (s && !Object.hasOwn(mapping, s)) mapping[s] = c.value
    }
    const local =
      taskStates.find((s) => mapping[s] === result.state) ||
      result.suggested ||
      inferState(result.label)
    if (local) mapping[local] = result.state
    setAdopt(local || state)
    setRemote(result)
    onTitle(result.title)
    change({ ...ref, baseline: same ? binding.baseline : result.state, mapping })
    onPending(false)
    if (!same && local) setState(local)
  }
  const choices = remote ? [{ value: remote.state, label: remote.label }, ...remote.choices] : []
  const available = [...new Map(choices.filter((c) => !!c.value).map((c) => [c.value, c])).values()]
  return (
    <details className="task-connection" open={!!preset || !!binding || undefined}>
      <summary>外部事项{binding ? ' · ' + names[binding.provider] : ''}</summary>
      <div className="stack">
        <Field label="任务平台">
          <Choice
            disabled={op.busy}
            value={ref.provider}
            options={Object.entries(names).map(([value, label]) => ({ value, label }))}
            onValueChange={(p) => revise({ ...ref, provider: p as TaskRef['provider'], link: '' })}
          />
        </Field>
        <Field label="事项或记录链接">
          <input
            disabled={op.busy}
            value={ref.link}
            onChange={(e) => revise({ ...ref, link: e.target.value })}
            placeholder={
              ref.provider === 'jira'
                ? 'https://team.atlassian.net/browse/PM-123'
                : ref.provider === 'project'
                  ? 'https://project.feishu.cn/空间/类型/detail/123'
                  : 'https://企业.feishu.cn/base/…?table=…&record=…'
            }
          />
        </Field>
        {ref.provider === 'bitable' && (
          <div className="form-grid">
            {(['titleField', 'statusField'] as const).map((key, i) => (
              <Field key={key} label={i ? '状态列' : '标题列'}>
                <input
                  value={ref[key] || ''}
                  onChange={(e) => revise({ ...ref, [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        )}
        <div className="actions">
          <Button disabled={op.busy || !ref.link} onClick={() => void op.run(read)}>
            读取远端事项
          </Button>
          {binding && (
            <Button
              disabled={op.busy}
              onClick={() => {
                change(undefined)
                onPending(false)
                setRemote(null)
                setRef({ ...ref, link: '' })
              }}
            >
              解除关联
            </Button>
          )}
        </div>
        {binding && remote && (
          <>
            <p className="connection-help">
              {remote.title} · 远端当前状态「{remote.label}」
            </p>
            <div className="form-grid">
              <Field label="将远端当前状态对应为">
                <Choice
                  value={adopt}
                  options={taskStates}
                  onValueChange={(v) => setAdopt(v as TaskState)}
                />
              </Field>
              <div className="actions">
                <Button
                  onClick={() => {
                    setState(adopt)
                    change({
                      ...binding,
                      baseline: remote.state,
                      mapping: { ...binding.mapping, [adopt]: remote.state },
                    })
                  }}
                >
                  采用远端状态
                </Button>
              </div>
            </div>
            <Field
              label={'本地「' + state + '」对应的远端目标'}
              hint="只列出当前工作流允许的转换。"
            >
              {remote.free ? (
                <input
                  value={binding.mapping[state] || ''}
                  onChange={(e) =>
                    change({ ...binding, mapping: { ...binding.mapping, [state]: e.target.value } })
                  }
                />
              ) : (
                <Choice
                  value={binding.mapping[state] || ''}
                  options={[{ value: '', label: '选择目标状态' }, ...available]}
                  onValueChange={(v) =>
                    change({ ...binding, mapping: { ...binding.mapping, [state]: v } })
                  }
                />
              )}
            </Field>
          </>
        )}
        {binding && !remote && <small>读取远端事项可查看当前状态及可用转换。</small>}
        <ErrorLine text={op.error} />
      </div>
    </details>
  )
}

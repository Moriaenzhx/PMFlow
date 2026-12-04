import { Check, GitCompareArrows } from 'lucide-react'
import { useState } from 'react'
import { applyChange, get, impacts, last, propose } from '../domain/engine'
import { fieldLabels, type Change, type FieldKey, type Fields, type Schema } from '../domain/types'
import { useApp } from '../state'
import { readable } from '../studio/text'
import { Badge, Button, Dialog, Field, Footer, SectionHead } from '../ui'

export const fieldKeys = Object.keys(fieldLabels) as FieldKey[]
export function SchemaEditor({
  schema,
  close,
  done,
}: {
  schema: Schema
  close: () => void
  done: (id: string) => void
}) {
  const { edit } = useApp(),
    [base] = useState(last(schema.versions)),
    [fields, setFields] = useState<Fields>({ ...base.fields }),
    [reason, setReason] = useState('')
  return (
    <Dialog
      wide
      title="编辑方案模型"
      subtitle={schema.title + ' · 基于 v' + base.version + ' 提交变更'}
      onClose={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          let id = ''
          if (
            await edit((s) => {
              if (last(get(s.schemas, schema.id).versions).version !== base.version)
                throw new Error('基线版本已变化，请重新打开。')
              id = propose(s, schema.id, fields, reason).id
            }, '变更申请已创建')
          )
            done(id)
        }}
      >
        <div className="form-body stack">
          <div className="form-grid">
            {fieldKeys.map((k) => (
              <Field label={fieldLabels[k]} key={k}>
                <textarea
                  rows={2}
                  value={fields[k]}
                  placeholder={k === 'flow' ? '每行一个流程步骤' : '待确认'}
                  onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          <Field label="变更说明">
            <input
              value={reason}
              required
              onChange={(e) => setReason(e.target.value)}
              placeholder="说明修改原因与依据"
            />
          </Field>
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          <Button type="submit" variant="primary" icon={GitCompareArrows}>
            预览变更
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
export function ChangeDialog({ change, close }: { change: Change; close: () => void }) {
  const { space, edit } = useApp(),
    schema = get(space.schemas, change.schemaId),
    base = schema.versions.find((v) => v.version === change.base)!
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const pending = change.state === '待确认',
    delta = impacts(space, change)
  return (
    <Dialog
      title={pending ? '确认方案变更' : '方案变更记录'}
      subtitle={change.title + ' · 基线 v' + change.base}
      onClose={close}
      wide
    >
      <div className="form-body stack">
        <p className="pre">{change.reason}</p>
        <div className="diff-list">
          {fieldKeys
            .filter((k) => base.fields[k] !== change.fields[k])
            .map((k) => (
              <div key={k}>
                <b>{fieldLabels[k]}</b>
                <div className="diff-old">− {base.fields[k] || '待确认'}</div>
                <div className="diff-new">+ {change.fields[k] || '待确认'}</div>
              </div>
            ))}
        </div>
        {pending && (
          <>
            <SectionHead title="交付物影响" count={delta.filter((x) => x.affected).length} />
            {delta.map((x) => (
              <details className="context-details" key={x.artifact.id}>
                <summary>
                  {x.artifact.kind} · {x.affected ? '内容将更新' : '仅同步方案版本'}
                  {x.affected && x.previous.manual ? ' · 需合并人工修改' : ''}
                </summary>
                <small>当前内容</small>
                <pre>{x.artifact.kind === 'PRD' ? readable(x.previous.body) : x.previous.body}</pre>
                <small>拟更新内容</small>
                <pre>{x.artifact.kind === 'PRD' ? readable(x.proposed) : x.proposed}</pre>
                {x.affected && x.previous.manual && (
                  <>
                    <div className="actions">
                      <Button
                        onClick={() => setOverrides({ ...overrides, [x.artifact.id]: x.previous.body })}
                      >
                        保留当前人工版本
                      </Button>
                      <Button
                        onClick={() => setOverrides({ ...overrides, [x.artifact.id]: x.proposed })}
                      >
                        采用方案生成版本
                      </Button>
                    </div>
                    <Field label={x.artifact.kind === 'PRD' ? '手动合并 HTML 正文' : '合并后的内容'}>
                      <textarea
                        rows={6}
                        value={overrides[x.artifact.id] ?? x.proposed}
                        onChange={(e) =>
                          setOverrides({ ...overrides, [x.artifact.id]: e.target.value })
                        }
                      />
                    </Field>
                    <Button
                      icon={Check}
                      onClick={() =>
                        setOverrides({
                          ...overrides,
                          [x.artifact.id]: overrides[x.artifact.id] ?? x.proposed,
                        })
                      }
                    >
                      {Object.hasOwn(overrides, x.artifact.id) ? '已核对合并结果' : '采用当前合并结果'}
                    </Button>
                  </>
                )}
              </details>
            ))}
            {space.tasks.some((t) => t.reqId === change.reqId) && (
              <div className="hint">
                需复核的交付任务：
                {space.tasks
                  .filter((t) => t.reqId === change.reqId)
                  .map((t) => t.title)
                  .join('、')}
                。应用后将重新进入方案评审。
              </div>
            )}
          </>
        )}
        {!pending && <Badge tone="green">{change.state}</Badge>}
      </div>
      <Footer>
        <Button onClick={close}>{pending ? '稍后处理' : '关闭'}</Button>
        {pending && (
          <>
            <Button
              onClick={async () => {
                if (
                  await edit((s) => {
                    const c = get(s.changes, change.id)
                    if (c.state !== '待确认') throw new Error('变更已经处理。')
                    c.state = '已退回'
                  }, '变更已退回')
                )
                  close()
              }}
            >
              退回变更
            </Button>
            <Button
              icon={Check}
              variant="primary"
              onClick={async () => {
                if (await edit((s) => applyChange(s, change.id, overrides), '已保存版本并同步交付物'))
                  close()
              }}
            >
              确认并同步
            </Button>
          </>
        )}
      </Footer>
    </Dialog>
  )
}

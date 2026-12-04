import { useEffect, useState } from 'react'
import { Blocks, Component, Figma, KanbanSquare, Plug, Table2 } from 'lucide-react'
import { useApp } from '../state'
import { Badge, Button, Dialog, Field, Footer, Glyph, SectionHead } from '../ui'
import { Choice } from '../Choice'
import type { Credentials, Provider } from '../domain/connections'
import { bridge, CredentialDialog, ErrorLine, message } from './common'
import { DesignLinks } from './DesignLinks'
import { DocumentImport, PublishDialog, TableImport } from './FeishuForms'
import { legacyDoc } from '../domain/document'

export function ConnectorHub() {
  const { space, go } = useApp()
  const [configured, setConfigured] = useState<Partial<Record<Provider, Credentials>>>({})
  const [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0)
  const [mcp, setMcp] = useState<Awaited<ReturnType<NonNullable<Window['pmflow']>['flowDetect']>>>(
    [],
  )
  const [detecting, setDetecting] = useState(false)
  const [credential, setCredential] = useState<Provider | null>(null),
    [action, setAction] = useState(''),
    [scope, setScope] = useState(space.requirements[0]?.id || 'workspace')
  const prds = space.artifacts.filter((a) => a.kind === 'PRD')
  const [prdId, setPrdId] = useState(prds[0]?.id || '')
  const prd = prds.find((a) => a.id === prdId)
  useEffect(() => {
    let alive = true
    if (window.pmflow)
      bridge()
        .connectorStatus(space.id)
        .then((r) => {
          if (alive) {
            setConfigured(r)
            setError('')
          }
        })
        .catch((e) => {
          if (alive) setError(message(e))
        })
    return () => {
      alive = false
    }
  }, [space.id, refresh])
  const cards = [
    {
      name: 'Axure',
      info: '归档 RP 源文件，运行云端或本地 HTML 原型。',
      icon: Component,
      provider: null,
      buttons: [['原型资源', 'axure']],
    },
    {
      name: 'Figma',
      info: '关联设计稿，读取画板、预览图和文件评论。',
      icon: Figma,
      provider: 'figma',
      buttons: [['设计稿与评论', 'figma']],
    },
    {
      name: '飞书云文档与多维表格',
      info: '读取文档到收件箱，发布 PRD，将表格记录关联到交付任务。',
      icon: Table2,
      provider: 'feishu',
      buttons: [
        ['读取文档', 'docs'],
        ['发布 PRD', 'choose-prd'],
        ['同步数据表', 'table'],
      ],
    },
    {
      name: '飞书项目',
      info: '关联状态流工作项，在交付跟进中读取和回写状态。',
      icon: Blocks,
      provider: 'project',
      buttons: [['关联工作项', 'tasks']],
    },
    {
      name: 'Jira Cloud',
      info: '关联事项，按项目工作流同步任务状态。',
      icon: KanbanSquare,
      provider: 'jira',
      buttons: [['关联事项', 'tasks']],
    },
  ] as const
  return (
    <>
      <SectionHead title="设计与协作平台" />
      {!window.pmflow && (
        <p className="connection-help">请在 PMFlow 桌面版中配置凭据、导入原型及同步平台数据。</p>
      )}
      <ErrorLine text={error} />
      <div className="panel connector-list">
        {cards.map((c) => (
          <div className="record-row connector-card" key={c.name}>
            <Glyph icon={c.icon} />
            <div className="record-copy">
              <strong>{c.name}</strong>
              <small>{c.info}</small>
            </div>
            <div className="connector-actions">
              {c.provider && (
                <>
                  <Badge tone={configured[c.provider] ? 'green' : 'gray'}>
                    {configured[c.provider] ? '已存凭据' : '待配置'}
                  </Badge>
                  <Button
                    icon={Plug}
                    disabled={!window.pmflow}
                    onClick={() => setCredential(c.provider)}
                  >
                    配置
                  </Button>
                </>
              )}
              {c.buttons.map(([name, target]) => (
                <Button
                  key={name}
                  disabled={!window.pmflow}
                  onClick={() =>
                    target === 'tasks'
                      ? go(
                          'delivery',
                          undefined,
                          undefined,
                          c.provider === 'jira' ? '关联 Jira' : '关联飞书项目',
                        )
                      : setAction(target)
                  }
                >
                  {name}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <section className="panel pad stack">
        <SectionHead title="Flow Runtime">
          <Button
            disabled={!window.pmflow || detecting}
            onClick={async () => {
              setDetecting(true)
              try {
                setMcp(await window.pmflow!.flowDetect())
              } catch (e) {
                setError(message(e))
              } finally {
                setDetecting(false)
              }
            }}
          >
            {detecting ? '正在检测…' : '检测本机 MCP 工具'}
          </Button>
        </SectionHead>
        <p>
          从关联需求生成 Word、Excel、PowerPoint、XMind
          和交互原型，也可以调度模型、读取外部资料和创建 Figma 画布。
        </p>
        {mcp.map((s) => (
          <details key={s.name}>
            <summary>
              {s.name} · {s.error ? '未连接' : s.tools.length + ' 个工具'}
            </summary>
            <p className="pre">{s.error || s.tools.join('、')}</p>
          </details>
        ))}
        <div className="actions">
          <Button onClick={() => go('assets', undefined, undefined, '新建工作流')}>
            新建工作流
          </Button>
          <Button onClick={() => go('assets', undefined, undefined, '工作流')}>查看执行记录</Button>
        </div>
      </section>
      <SectionHead title="本地文件与模型" />
      {credential && (
        <CredentialDialog
          provider={credential}
          existing={configured[credential]}
          close={() => setCredential(null)}
          saved={() => {
            setCredential(null)
            setRefresh((n) => n + 1)
          }}
        />
      )}
      {(action === 'axure' || action === 'figma') && (
        <Dialog
          title={action === 'axure' ? 'Axure 原型' : 'Figma 设计稿与评论'}
          wide
          onClose={() => setAction('')}
        >
          <div className="form-body stack">
            <Field label="关联需求">
              <Choice
                value={scope}
                options={[
                  { value: 'workspace', label: '当前产品空间' },
                  ...space.requirements.map((r) => ({ value: r.id, label: r.title })),
                ]}
                onValueChange={setScope}
              />
            </Field>
            <DesignLinks key={scope + action} scope={scope} only={action} />
          </div>
          <Footer>
            <Button onClick={() => setAction('')}>完成</Button>
          </Footer>
        </Dialog>
      )}
      {action === 'docs' && <DocumentImport close={() => setAction('')} />}
      {action === 'choose-prd' && (
        <Dialog title="选择要发布的 PRD" onClose={() => setAction('')}>
          <div className="form-body">
            {prds.length ? (
              <Field label="已保存的 PRD">
                <Choice
                  value={prdId}
                  options={prds.map((a) => ({ value: a.id, label: a.title }))}
                  onValueChange={setPrdId}
                />
              </Field>
            ) : (
              <p>此空间尚无 PRD。请先在方案设计中生成文档。</p>
            )}
          </div>
          <Footer>
            <Button onClick={() => setAction('')}>取消</Button>
            <Button disabled={!prd} onClick={() => setAction('publish')}>
              选择发布位置
            </Button>
          </Footer>
        </Dialog>
      )}
      {action === 'publish' && prd && (
        <PublishDialog
          artifact={prd.id}
          title={prd.title}
          html={legacyDoc(prd.versions[prd.versions.length - 1].body)}
          close={() => setAction('')}
        />
      )}
      {action === 'table' && <TableImport close={() => setAction('')} />}
    </>
  )
}

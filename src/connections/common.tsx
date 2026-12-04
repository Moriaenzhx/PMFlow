import { useRef, useState } from 'react'
import { Button, Dialog, Field, Footer } from '../ui'
import { useApp } from '../state'
import type { Credentials, Provider } from '../domain/connections'
import './connections.css'

export const providerNames = {
  figma: 'Figma',
  feishu: '飞书开放平台',
  project: '飞书项目',
  jira: 'Jira Cloud',
}
export function bridge() {
  if (!window.pmflow) throw new Error('请在 PMFlow 桌面版中使用此连接。')
  return window.pmflow
}
export const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  )
export function useOperation() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const lock = useRef(false)
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(message(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, error, run, clear: () => setError('') }
}
export function ErrorLine({ text }: { text: string }) {
  return text ? (
    <p className="connection-error" role="alert">
      {text}
    </p>
  ) : null
}
const fields: Record<Provider, [keyof Credentials, string, string][]> = {
  figma: [],
  feishu: [['appId', 'App ID', 'cli_…']],
  project: [
    ['appId', 'Plugin ID', '插件 ID'],
    ['userKey', 'User Key', '飞书项目用户标识'],
  ],
  jira: [
    ['site', '站点地址', 'https://team.atlassian.net'],
    ['email', '账号邮箱', 'name@company.com'],
    ['cloudId', 'Cloud ID（有作用域的令牌必填）', ''],
  ],
}
const help = {
  figma:
    '授予个人访问令牌 file_content:read 和 file_comments:read。启用自动刷新时，可额外授予 file_metadata:read，减少整份设计稿的读取次数。',
  feishu:
    '使用飞书自建应用的凭据。为应用开通所需的云文档、多维表格权限，并把目标文档或数据表共享给应用。知识库链接还需要节点读取权限。',
  project:
    '使用在目标空间启用的飞书项目插件，授予工作项读取和状态流转权限。这里使用飞书项目插件凭据。',
  jira: '填写 Jira Cloud 站点及有权查看和流转事项的账号。带作用域的 API 令牌还需填写对应的 Cloud ID。',
}
export function CredentialDialog({
  provider,
  existing,
  close,
  saved,
}: {
  provider: Provider
  existing?: Credentials
  close: () => void
  saved: () => void
}) {
  const { space } = useApp(),
    op = useOperation()
  const [form, setForm] = useState<Credentials>({ ...existing, secret: '' })
  function change(key: keyof Credentials, value: string) {
    setForm({ ...form, [key]: value })
  }
  return (
    <Dialog
      title={'配置 ' + providerNames[provider]}
      subtitle={space.title}
      onClose={() => {
        if (!op.busy) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void op.run(async () => {
            await bridge().connectorSave(space.id, provider, form)
            saved()
          })
        }}
      >
        <div className="form-body stack">
          <p className="connection-help">{help[provider]}</p>
          {fields[provider].map(([key, label, placeholder]) => (
            <Field key={key} label={label}>
              <input
                required={key !== 'cloudId'}
                value={form[key] || ''}
                placeholder={placeholder}
                onChange={(e) => change(key, e.target.value)}
              />
            </Field>
          ))}
          <Field
            label={
              provider === 'feishu'
                ? 'App Secret'
                : provider === 'project'
                  ? 'Plugin Secret'
                  : '访问令牌'
            }
            hint="凭据使用操作系统加密，按产品空间保存。"
          >
            <input
              type="password"
              autoComplete="new-password"
              required={!existing}
              value={form.secret}
              placeholder={existing ? '已保存，留空沿用当前凭据' : ''}
              onChange={(e) => change('secret', e.target.value)}
            />
          </Field>
          <ErrorLine text={op.error} />
        </div>
        <Footer>
          {existing && (
            <Button
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  await bridge().connectorSave(space.id, provider, null)
                  saved()
                })
              }
            >
              断开连接
            </Button>
          )}
          <Button onClick={close} disabled={op.busy}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={op.busy}>
            保存凭据
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}

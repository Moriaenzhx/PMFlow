import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileInput, RefreshCw } from 'lucide-react'
import { useApp } from '../state'
import { Button, Field } from '../ui'
import { Choice } from '../Choice'
import type { Designs } from '../domain/connections'
import { bridge, ErrorLine, useOperation } from './common'

export function useFigmaRefresh() {
  const { space, edit, notify } = useApp()
  const current = useRef(space)
  current.current = space
  useEffect(() => {
    if (!window.pmflow) return
    let alive = true,
      running = false
    const attempts = new Map<string, number>()
    const interval = 30 * 60 * 1000
    async function refresh() {
      if (running || !alive || document.hidden) return
      running = true
      try {
        const s = current.current
        for (const [key, design] of Object.entries(s.designs || {})) {
          if (!alive) break
          const f = design.figma
          if (
            !f?.auto ||
            Date.now() - Math.max(attempts.get(key) || 0, Date.parse(f.snapshot.at) || 0) < interval
          )
            continue
          attempts.set(key, Date.now())
          try {
            const snapshot = await bridge().connectorFigma(
              s.id,
              f.link,
              f.snapshot.selected,
              f.snapshot,
            )
            if (alive)
              await edit(
                (next) => {
                  const n = next.designs?.[key]?.figma
                  if (n?.auto && n.link === f.link && n.snapshot.at === f.snapshot.at)
                    n.snapshot = snapshot
                },
                undefined,
                s.id,
              )
          } catch (e) {
            if (alive)
              notify('Figma 自动刷新失败。' + String(e instanceof Error ? e.message : e), true)
          }
        }
      } finally {
        running = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [space.id, edit, notify])
}

export function DesignLinks({ scope, only }: { scope: string; only?: 'figma' | 'axure' }) {
  const { space, edit } = useApp(),
    op = useOperation(),
    record = space.designs?.[scope] || {}
  const fg = record.figma,
    ax = record.axure,
    snap = fg?.snapshot
  const [link, setLink] = useState(fg?.link || ''),
    [cloud, setCloud] = useState(ax?.link || '')
  const modify = (change: (d: Designs) => void) =>
    edit(
      (s) => {
        const all = (s.designs ||= {})
        change((all[scope] ||= {}))
      },
      undefined,
      space.id,
    )
  async function load(linkValue: string, selected?: string) {
    const snapshot = await bridge().connectorFigma(space.id, linkValue, selected, fg?.snapshot)
    await modify((d) => {
      d.figma = { link: linkValue, auto: d.figma?.auto ?? false, snapshot }
    })
  }
  return (
    <div className="connection-designs">
      {only !== 'axure' && (
        <section className="panel pad stack">
          <h3>Figma 设计稿</h3>
          <Field label="设计文件或画板链接">
            <input
              type="url"
              value={link}
              placeholder="https://www.figma.com/design/…"
              onChange={(e) => setLink(e.target.value)}
            />
          </Field>
          <div className="actions">
            <Button
              icon={RefreshCw}
              disabled={!link.trim() || op.busy}
              onClick={() =>
                void op.run(() =>
                  load(link.trim(), link.trim() === fg?.link ? snap?.selected : undefined),
                )
              }
            >
              {op.busy ? '正在处理…' : fg?.link === link ? '刷新设计稿' : '读取设计稿'}
            </Button>
            {fg && (
              <label className="connection-check">
                <input
                  type="checkbox"
                  checked={fg.auto}
                  onChange={(e) => {
                    const auto = e.target.checked
                    void modify((d) => {
                      if (d.figma) d.figma.auto = auto
                    })
                  }}
                />
                每 30 分钟自动刷新
              </label>
            )}
          </div>
          {snap && (
            <>
              <strong>{snap.name}</strong>
              {snap.frames.length > 0 && (
                <Field label="画板">
                  <Choice
                    value={snap.selected}
                    options={snap.frames.map((f) => ({
                      value: f.id,
                      label: f.page + ' / ' + f.name,
                    }))}
                    onValueChange={(id) => void op.run(() => load(fg!.link, id))}
                    disabled={op.busy}
                  />
                </Field>
              )}
              {snap.image && (
                <img
                  className="connector-frame"
                  src={'./design-image/' + snap.image + '.png'}
                  alt={snap.frames.find((f) => f.id === snap.selected)?.name || snap.name}
                />
              )}
              <small>上次读取 {new Date(snap.at).toLocaleString()}</small>
              {snap.note && <p role="status">{snap.note}</p>}
              <details>
                <summary>文件评论（{snap.comments.length}）</summary>
                <div className="connection-comments">
                  {snap.comments.map((c) => (
                    <div key={c.id}>
                      <strong>{c.author}</strong>
                      {c.resolved ? ' · 已解决' : ''}
                      <p>{c.text}</p>
                    </div>
                  ))}
                </div>
              </details>
            </>
          )}
        </section>
      )}
      {only !== 'figma' && (
        <section className="panel pad stack">
          <h3>Axure 交互原型</h3>
          <div className="actions">
            <Button
              icon={FileInput}
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  const f = await bridge().axureImport('rp')
                  if (f)
                    await modify((d) => {
                      ;(d.axure ||= {}).source = f
                    })
                })
              }
            >
              导入 .rp 源文件
            </Button>
            {ax?.source && (
              <Button
                disabled={op.busy}
                onClick={() =>
                  void op.run(() => bridge().axureOpen(ax.source!.key, ax.source!.name))
                }
              >
                用 Axure RP 打开
              </Button>
            )}
            <Button
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  const sitemap = await bridge().axureSitemap()
                  await modify((d) => {
                    ;(d.axure ||= {}).sitemap = sitemap
                  })
                })
              }
            >
              读取已打开 RP 的页面树
            </Button>
          </div>
          {ax?.source && <small>已归档 {ax.source.name}</small>}
          {ax?.sitemap && (
            <details>
              <summary>RP 页面树 · {new Date(ax.sitemap.at).toLocaleString()}</summary>
              <pre className="axure-sitemap">{ax.sitemap.text}</pre>
            </details>
          )}
          <Field label="Axure Cloud 原型链接">
            <input
              type="url"
              value={cloud}
              onChange={(e) => setCloud(e.target.value)}
              placeholder="https://…axshare.com"
            />
          </Field>
          <div className="actions">
            <Button
              icon={ExternalLink}
              disabled={!cloud.trim() || op.busy}
              onClick={() =>
                void op.run(async () => {
                  const target = cloud.trim()
                  await bridge().axurePreview({ link: target })
                  await modify((d) => {
                    ;(d.axure ||= {}).link = target
                  })
                })
              }
            >
              打开云端原型
            </Button>
            <Button
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  const f = await bridge().axureImport('html')
                  if (f)
                    await modify((d) => {
                      ;(d.axure ||= {}).html = f
                    })
                })
              }
            >
              导入 HTML 目录
            </Button>
            {ax?.html && (
              <Button
                disabled={op.busy}
                onClick={() => void op.run(() => bridge().axurePreview(ax.html!))}
              >
                运行本地原型
              </Button>
            )}
          </div>
          {ax?.html ? (
            <small>本地原型 · {ax.html.name}</small>
          ) : (
            <small>在 Axure RP 的「发布 → 生成 HTML 文件」中导出整个目录，即可离线操作原型。</small>
          )}
        </section>
      )}
      <ErrorLine text={op.error} />
    </div>
  )
}

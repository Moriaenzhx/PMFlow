import { useId } from 'react'
import { Workflow } from 'lucide-react'
import { readFlow } from './domain/artifacts'
import { Empty } from './ui'

export function FlowPreview({ body }: { body: string }) {
  const marker = useId().replace(/:/g, '')
  let flow
  try {
    flow = readFlow(body)
  } catch (e) {
    return <p className="form-error">{String(e)}</p>
  }
  if (!flow.nodes.length) return <Empty title="请在方案中补充业务流程" icon={Workflow} />
  const { nodes, edges } = flow,
    width = 520,
    step = 74,
    margin = 30
  return (
    <div className="flow-preview">
      <svg
        viewBox={'0 0 ' + width + ' ' + (nodes.length * step + 20)}
        role="img"
        aria-label="业务流程图"
      >
        <defs>
          <marker
            id={marker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10z" fill="var(--muted)" />
          </marker>
        </defs>
        {edges.map(([a, b], i) => {
          const from = nodes.findIndex((n) => n.id === a),
            to = nodes.findIndex((n) => n.id === b)
          const y1 = margin + from * step + 19,
            y2 = margin + to * step - 19
          return (
            <path
              key={i}
              d={
                to === from + 1
                  ? 'M260 ' + y1 + ' V' + (y2 - 2)
                  : 'M380 ' +
                    (y1 - 19) +
                    ' C465 ' +
                    (y1 - 19) +
                    ' 465 ' +
                    (y2 + 19) +
                    ' 381 ' +
                    (y2 + 19)
              }
              fill="none"
              stroke="var(--muted)"
              strokeWidth="1.5"
              markerEnd={'url(#' + marker + ')'}
            />
          )
        })}
        {nodes.map((n, i) => (
          <g key={n.id}>
            <title>{n.label}</title>
            <rect
              x="140"
              y={margin + i * step - 19}
              width="240"
              height="38"
              rx="8"
              fill={i === 0 ? 'var(--selected)' : '#fff'}
              stroke="var(--accent-line)"
            />
            <text
              x="260"
              y={margin + i * step + 5}
              textAnchor="middle"
              fontSize="14"
              fill="var(--text)"
            >
              {n.label.length > 16 ? n.label.slice(0, 15) + '…' : n.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

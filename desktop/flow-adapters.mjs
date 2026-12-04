import { capabilities } from '../shared/flow-catalog.mjs'
import { readAxureSitemap } from './axure-sitemap.mjs'
import { figmaSelection } from './mcp.mjs'

// Adapters accept a project-scoped input snapshot, dependency outputs and an AbortSignal.
// A canvas adapter additionally supplies a handoff payload and waits for a verified receipt.
export function createAdapters({
  connectors,
  readAxure = readAxureSitemap,
  readFigma = figmaSelection,
}) {
  const sources = {
    async axure({ signal }) {
      return { text: (await readAxure(undefined, undefined, signal)).text, source: 'Axure RP' }
    },
    async feishu({ job, step }) {
      const d = await connectors.connectorDocument(job.spaceId, step.link)
      return { source: d.title, revision: d.revision, link: step.link, text: d.text }
    },
    async figmaRead({ job, step, signal }) {
      if (!step.link) return { source: 'Figma 桌面端选区', text: await readFigma(signal) }
      const s = await connectors.connectorFigma(job.spaceId, step.link)
      return {
        source: s.name,
        version: s.version,
        link: step.link,
        selected: s.selected,
        frames: s.frames,
        comments: s.comments,
        image: s.image,
        text: [
          ...s.frames.map((f) => f.page + ' / ' + f.name),
          ...s.comments.map((c) => c.text),
        ].join('\n'),
      }
    },
  }
  const handoffs = {
    design: ({ job, step, title }) => ({
      format: 'pmflow-design-v1',
      assetId: job.id + '/design',
      project: job.input.project,
      title,
      sections: step.sections,
    }),
  }
  return Object.fromEntries(
    capabilities.map((c) => [
      c.id,
      {
        descriptor: c,
        read: sources[c.id],
        handoff: handoffs[c.id],
        async render(ctx) {
          const { default: formats } = await import('./flow-formats.cjs')
          const { job, step, title } = ctx
          const bytes = await formats.renderFormat(
            c.id,
            title,
            step.sections,
            job.input,
            handoffs[c.id]?.(ctx) || step.raw,
          )
          formats.validateFormat(c.ext, bytes)
          return bytes
        },
      },
    ]),
  )
}

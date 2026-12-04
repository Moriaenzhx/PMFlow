figma.showUI(__html__, { width: 360, height: 305, themeColors: true })
let applying = false
figma.ui.onmessage = async function (message) {
  if (message.type !== 'apply' || applying) return
  applying = true
  let root,
    creating = false
  try {
    const d = message.design
    if (
      d.format !== 'pmflow-design-v1' ||
      !Array.isArray(d.sections) ||
      !d.sections.length ||
      d.sections.length > 50
    )
      throw Error('设计数据无效。')
    const font = { family: 'Inter', style: 'Regular' }
    await figma.loadFontAsync(font)
    const children = figma.currentPage.children
    root = children.find((n) => n.getPluginData('pmflow.asset') === d.assetId)
    const paint = (r, g, b) => [{ type: 'SOLID', color: { r: r / 255, g: g / 255, b: b / 255 } }]
    function label(parent, content, size) {
      const text = figma.createText()
      parent.appendChild(text)
      text.fontName = font
      text.fontSize = size
      text.characters = content
      text.layoutAlign = 'STRETCH'
      text.textAutoResize = 'HEIGHT'
      text.fills = paint(33, 37, 61)
      return text
    }
    if (!root) {
      creating = true
      root = figma.createFrame()
      root.name = d.title
      root.layoutMode = 'HORIZONTAL'
      root.primaryAxisSizingMode = 'AUTO'
      root.counterAxisSizingMode = 'AUTO'
      root.itemSpacing = 32
      root.paddingTop = root.paddingBottom = root.paddingLeft = root.paddingRight = 32
      root.fills = paint(241, 241, 249)
      root.x = Math.round(figma.viewport.center.x)
      root.y = Math.round(figma.viewport.center.y)
      for (const section of d.sections) {
        const screen = figma.createFrame()
        root.appendChild(screen)
        screen.name = section.title
        screen.layoutMode = 'VERTICAL'
        screen.resize(460, 120)
        screen.primaryAxisSizingMode = 'AUTO'
        screen.itemSpacing = 16
        screen.paddingTop = screen.paddingBottom = screen.paddingLeft = screen.paddingRight = 24
        screen.cornerRadius = 12
        screen.fills = paint(255, 255, 255)
        label(screen, d.project, 13).fills = paint(91, 73, 185)
        label(screen, section.title, 25)
        for (const line of section.lines) label(screen, line, 16)
      }
      root.setPluginData('pmflow.asset', d.assetId)
    }
    figma.currentPage.selection = [root]
    figma.viewport.scrollAndZoomIntoView([root])
    // Figma reserves fileKey for some plugin types; the node receipt also works without it.
    let fileKey = ''
    try {
      fileKey = figma.fileKey || ''
    } catch {}
    figma.ui.postMessage({
      type: 'receipt',
      nodeId: root.id,
      fileName: figma.root.name,
      fileKey,
    })
  } catch (e) {
    if (creating && root) root.remove()
    figma.ui.postMessage({ type: 'error', text: String(e.message || e) })
  } finally {
    applying = false
  }
}

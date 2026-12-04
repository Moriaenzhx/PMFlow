const { randomUUID } = require('node:crypto')
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate')
const PptxGenJS = require('pptxgenjs')

const xml = (s) =>
  String(s)
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(
      /[<>&"']/g,
      (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c],
    )
const sourceLabel = (input) =>
  [input.project, input.code || input.title, '方案 v' + input.schemaVersion].join(' · ')

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships'
function relationships(items) {
  return (
    '<Relationships xmlns="' +
    packageRel +
    '">' +
    items
      .map(
        ([id, type, target]) =>
          '<Relationship Id="' +
          id +
          '" Type="' +
          officeRel +
          '/' +
          type +
          '" Target="' +
          target +
          '"/>',
      )
      .join('') +
    '</Relationships>'
  )
}
function officePackage(main, parts, types, relations) {
  const contentTypes =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    Object.entries(types)
      .map(
        ([name, type]) =>
          '<Override PartName="/' +
          name +
          '" ContentType="application/vnd.openxmlformats-officedocument.' +
          type +
          '+xml"/>',
      )
      .join('') +
    '</Types>'
  const documents = {
    ...parts,
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': relationships([['rId1', 'officeDocument', main]]),
    ...relations,
  }
  return Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(documents).map(([name, body]) => [name, strToU8(declaration + body)]),
      ),
      { level: 6 },
    ),
  )
}
function word(title, sections, input) {
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const paragraph = (text, style = 'Normal') =>
    '<w:p><w:pPr><w:pStyle w:val="' +
    style +
    '"/></w:pPr><w:r><w:t xml:space="preserve">' +
    xml(text) +
    '</w:t></w:r></w:p>'
  const style = (id, name, size, color, extra = '') =>
    '<w:style w:type="paragraph" w:styleId="' +
    id +
    '"' +
    (id === 'Normal' ? ' w:default="1"' : '') +
    '><w:name w:val="' +
    name +
    '"/><w:pPr><w:spacing w:after="150"/>' +
    extra +
    '</w:pPr><w:rPr><w:rFonts w:ascii="Aptos" w:eastAsia="Microsoft YaHei"/>' +
    (id === 'Title' || id === 'Heading1' ? '<w:b/>' : '') +
    '<w:color w:val="' +
    color +
    '"/><w:sz w:val="' +
    size +
    '"/></w:rPr></w:style>'
  const styles =
    '<w:styles xmlns:w="' +
    ns +
    '">' +
    style('Normal', 'Normal', 22, '232842') +
    style('Title', 'Title', 42, '242547') +
    style('Subtitle', 'Subtitle', 19, '6C6586') +
    style('Heading1', 'heading 1', 29, '443990', '<w:outlineLvl w:val="0"/>') +
    '</w:styles>'
  const content =
    paragraph(title, 'Title') +
    paragraph(sourceLabel(input), 'Subtitle') +
    sections
      .map((s) => paragraph(s.title, 'Heading1') + s.lines.map((v) => paragraph(v)).join(''))
      .join('')
  return officePackage(
    'word/document.xml',
    {
      'word/document.xml':
        '<w:document xmlns:w="' +
        ns +
        '"><w:body>' +
        content +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>',
      'word/styles.xml': styles,
    },
    {
      'word/document.xml': 'wordprocessingml.document.main',
      'word/styles.xml': 'wordprocessingml.styles',
    },
    { 'word/_rels/document.xml.rels': relationships([['rId1', 'styles', 'styles.xml']]) },
  )
}
function workbook(title, sections, input, dictionary) {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rows = [
    [sourceLabel(input)],
    dictionary ? ['字段', '类型', '含义', '约束'] : ['编号', '场景', '验证内容', '执行结果'],
    ...sections.map((s, i) =>
      dictionary
        ? [s.title, s.lines[0] || '', s.lines[1] || '', s.lines.slice(2).join('\n')]
        : [i + 1, s.title, s.lines.join('\n'), '待验证'],
    ),
  ]
  const cells = rows
    .map(
      (r, y) =>
        '<row r="' +
        (y + 1) +
        '"' +
        (y === 0 ? ' ht="25" customHeight="1"' : '') +
        '>' +
        r
          .map((v, x) => {
            const props =
              'r="' +
              String.fromCharCode(65 + x) +
              (y + 1) +
              '" s="' +
              (y === 0 ? 1 : y === 1 ? 2 : 3) +
              '"'
            return typeof v === 'number'
              ? '<c ' + props + '><v>' + v + '</v></c>'
              : '<c ' +
                  props +
                  ' t="inlineStr"><is><t xml:space="preserve">' +
                  xml(v) +
                  '</t></is></c>'
          })
          .join('') +
        '</row>',
    )
    .join('')
  const stylesheet =
    '<styleSheet xmlns="' +
    ns +
    '"><fonts count="3"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="14"/><color rgb="FF35316B"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5648BB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  const sheet =
    '<worksheet xmlns="' +
    ns +
    '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    [dictionary ? 33 : 10, 30, 68, 36]
      .map(
        (w, i) =>
          '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>',
      )
      .join('') +
    '</cols><sheetData>' +
    cells +
    '</sheetData><autoFilter ref="A2:D' +
    rows.length +
    '"/><mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells><pageMargins left="0.35" right="0.35" top="0.6" bottom="0.6" header="0.25" footer="0.25"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'
  return officePackage(
    'xl/workbook.xml',
    {
      'xl/workbook.xml':
        '<workbook xmlns="' +
        ns +
        '" xmlns:r="' +
        officeRel +
        '"><sheets><sheet name="' +
        (dictionary ? '数据字典' : '验收用例') +
        '" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/worksheets/sheet1.xml': sheet,
      'xl/styles.xml': stylesheet,
    },
    {
      'xl/workbook.xml': 'spreadsheetml.sheet.main',
      'xl/worksheets/sheet1.xml': 'spreadsheetml.worksheet',
      'xl/styles.xml': 'spreadsheetml.styles',
    },
    {
      'xl/_rels/workbook.xml.rels': relationships([
        ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
        ['rId2', 'styles', 'styles.xml'],
      ]),
    },
  )
}
async function deck(title, sections, input) {
  const ppt = new PptxGenJS()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.author = 'PMFlow'
  ppt.title = title
  ppt.theme = { headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei', lang: 'zh-CN' }
  function frame(cover = false) {
    const slide = ppt.addSlide()
    slide.background = { color: cover ? '262546' : 'FAFAFF' }
    slide.addText(sourceLabel(input), {
      x: 0.72,
      y: 0.4,
      w: 11.8,
      h: 0.35,
      fontSize: 12,
      color: cover ? 'C9C5FF' : '6256B8',
      margin: 0,
    })
    return slide
  }
  const cover = frame(true)
  cover.addText(title, {
    x: 0.72,
    y: 2,
    w: 11.8,
    h: 1.6,
    fontSize: 38,
    bold: true,
    color: 'FFFFFF',
    fit: 'shrink',
    margin: 0,
  })
  cover.addText(input.goal || input.problem, {
    x: 0.74,
    y: 4,
    w: 10.9,
    h: 1.5,
    fontSize: 18,
    color: 'E0DFF4',
    fit: 'shrink',
    margin: 0,
  })
  for (const section of sections) {
    const items = section.lines.length ? section.lines : ['待确认']
    for (let start = 0; start < items.length; start += 5) {
      const slide = frame()
      slide.addText(section.title + (start ? '（续）' : ''), {
        x: 0.7,
        y: 1,
        w: 12,
        h: 1,
        fontSize: 28,
        bold: true,
        color: '232443',
        fit: 'shrink',
        margin: 0,
      })
      const chunks = items.slice(start, start + 5)
      chunks.forEach((line, i) =>
        slide.addText(line, {
          x: 1.02,
          y: 2.18 + i * 0.87,
          w: 11.4,
          h: 0.78,
          fontSize: 19,
          color: '343B57',
          fit: 'shrink',
          valign: 'middle',
          bullet: { indent: 17 },
          margin: 0,
          breakLine: false,
        }),
      )
    }
  }
  return Buffer.from(await ppt.write({ outputType: 'nodebuffer', compression: true }))
}
function mindmap(title, sections) {
  const topic = (text, children = []) => ({
    id: randomUUID(),
    class: 'topic',
    title: text,
    ...(children.length && { children: { attached: children } }),
  })
  const sheet = {
    id: randomUUID(),
    class: 'sheet',
    title,
    rootTopic: {
      ...topic(
        title,
        sections.map((s) =>
          topic(
            s.title,
            s.lines.map((v) => topic(v)),
          ),
        ),
      ),
      structureClass: 'org.xmind.ui.logic.right',
    },
  }
  return Buffer.from(
    zipSync({
      'content.json': strToU8(JSON.stringify([sheet])),
      'metadata.json': strToU8(
        JSON.stringify({ creator: { name: 'PMFlow', version: '0.1' }, activeSheetId: sheet.id }),
      ),
      'manifest.json': strToU8(
        JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }),
      ),
    }),
  )
}
function prototypeField(control, name) {
  const label = xml(control.label)
  if (control.type === 'select') {
    const choices = control.options.map(
      (option) =>
        '<label class="choice"><input type="radio" name="' +
        name +
        '" value="' +
        xml(option) +
        '"> ' +
        xml(option) +
        '</label>',
    )
    return '<fieldset><legend>' + label + '</legend>' + choices.join(' ') + '</fieldset>'
  }
  if (control.type === 'checkbox')
    return '<label class="choice"><input type="checkbox"> ' + label + '</label>'
  const field =
    control.type === 'textarea'
      ? '<textarea rows="3"></textarea>'
      : '<input type="' + xml(control.type) + '">'
  return '<label class="field"><span>' + label + '</span>' + field + '</label>'
}
function prototype(title, sections, input) {
  const radios = sections
    .map(
      (section, i) =>
        '<input class="step" type="radio" name="step" id="s' +
        i +
        '" aria-label="' +
        xml(section.title) +
        '"' +
        (!i ? ' checked' : '') +
        '>',
    )
    .join('')
  const rules = sections
    .map(
      (_, i) =>
        '#s' +
        i +
        ':checked ~ main .screen-' +
        i +
        '{display:block}#s' +
        i +
        ':checked ~ nav .link-' +
        i +
        '{background:#e6e2ff;color:#5144ae}#s' +
        i +
        ':focus-visible ~ nav .link-' +
        i +
        '{outline:2px solid #6758c4}',
    )
    .join('')
  const tabs = sections
    .map((s, i) => '<label class="link-' + i + '" for="s' + i + '">' + xml(s.title) + '</label>')
    .join('')
  const screens = sections
    .map(
      (s, i) =>
        '<article class="screen-' +
        i +
        '"><small>' +
        xml(input.code || input.project) +
        '</small><h1>' +
        xml(s.title) +
        '</h1>' +
        s.lines.map((v) => '<p>' + xml(v) + '</p>').join('') +
        (s.controls?.length
          ? '<div class="fields">' +
            s.controls.map((c, n) => prototypeField(c, 'field-' + i + '-' + n)).join('') +
            '</div>'
          : '') +
        '<footer>' +
        (i ? '<label for="s' + (i - 1) + '">上一步</label>' : '') +
        (i + 1 < sections.length
          ? '<label class="primary" for="s' + (i + 1) + '">下一步</label>'
          : '<label class="primary" for="s0">返回起点</label>') +
        '</footer></article>',
    )
    .join('')
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>' +
    xml(title) +
    '</title><style>*{box-sizing:border-box}body{margin:0;background:#f6f6fc;color:#20233c;font:15px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;display:grid;grid-template-columns:minmax(120px,26%) 1fr;min-height:100vh}header{grid-column:1/-1;padding:15px 22px;background:#20223d;color:#fff;font-weight:700}nav{background:#fff;padding:16px 10px}label{cursor:pointer}nav label{display:block;padding:8px;border-radius:6px;margin-bottom:4px}main{padding:clamp(12px,3vw,36px)}article{display:none;background:#fff;padding:clamp(14px,3vw,32px);border:1px solid #dadbed;border-radius:12px}small{color:#6558b6}h1{margin:.3em 0}p{white-space:pre-wrap}footer{display:flex;gap:12px;margin-top:26px}footer label{padding:6px 14px;border:1px solid #ddd9f5;border-radius:6px}.primary{background:#594ac5;color:white}.step{position:absolute;opacity:0;width:1px;height:1px}' +
    '.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:16px;margin:22px 0}.fields .field{display:grid;align-content:start;gap:5px;font-weight:600}.field input,.field textarea{width:100%;border:1px solid #cbccdf;border-radius:6px;padding:8px 10px;font:inherit;color:inherit;background:#fff}.field :focus-visible{outline:2px solid #8173d7;outline-offset:1px}.fields fieldset{grid-column:1/-1;margin:0;border:0;padding:0}.fields legend{font-weight:600;margin-bottom:7px}.choice{display:inline-flex;gap:5px;align-items:center;padding:4px 9px;border:1px solid #dbd9ec;border-radius:6px}.choice:has(:checked){color:#5144ae;border-color:#8173d7;background:#eeebff}.choice input{accent-color:#594ac5}@media(max-width:520px){body{grid-template-columns:1fr;align-content:start}nav{display:flex;overflow-x:auto;gap:5px;padding:8px 12px}nav label{white-space:nowrap;margin:0}}' +
    rules +
    '</style><header>' +
    xml(title) +
    '</header>' +
    radios +
    '<nav>' +
    tabs +
    '</nav><main>' +
    screens +
    '</main></html>'
  )
}
async function renderFormat(kind, title, sections, input, extra) {
  if (kind === 'prd') return word(title, sections, input)
  if (kind === 'slides') return deck(title, sections, input)
  if (kind === 'dictionary' || kind === 'acceptance')
    return workbook(title, sections, input, kind === 'dictionary')
  if (kind === 'mindmap') return mindmap(title, sections)
  let text
  if (kind === 'prototype') text = prototype(title, sections, input)
  else if (kind === 'flow')
    text = [
      'flowchart TD',
      ...sections.map(
        (s, i) =>
          '  N' +
          i +
          '["' +
          Array.from(s.title, (c) =>
            /[\p{L}\p{N} _-]/u.test(c) ? c : '#' + c.codePointAt(0) + ';',
          ).join('') +
          '"]',
      ),
      ...sections.slice(1).map((_, i) => '  N' + i + ' --> N' + (i + 1)),
    ].join('\n')
  else if (kind === 'review')
    text =
      '# ' +
      title +
      '\n\n' +
      sections
        .map((s) => '## ' + s.title + '\n\n' + s.lines.map((v) => '- ' + v).join('\n'))
        .join('\n\n')
  else text = JSON.stringify(extra || { format: 'pmflow-design-v1', title, sections }, null, 2)
  return Buffer.from(text, 'utf8')
}
function validateFormat(ext, bytes) {
  if (!bytes.length || bytes.length > 30 * 1024 * 1024)
    throw new Error('成果文件为空或超过 30 MB。')
  const part = {
    docx: 'word/document.xml',
    xlsx: 'xl/workbook.xml',
    pptx: 'ppt/presentation.xml',
    xmind: 'content.json',
  }[ext]
  if (part) {
    const entries = unzipSync(bytes, {
      filter: (e) => e.name === part || e.name === '[Content_Types].xml',
    })
    if (!entries[part]?.length || (ext !== 'xmind' && !entries['[Content_Types].xml']))
      throw new Error('成果文件缺少必要的文档结构。')
    if (ext === 'xmind' && !JSON.parse(strFromU8(entries[part]))[0]?.rootTopic)
      throw new Error('思维导图缺少根节点。')
  } else if (ext === 'json') JSON.parse(bytes.toString('utf8'))
  else if (ext === 'html' && !bytes.toString('utf8').startsWith('<!doctype html>'))
    throw new Error('原型文件格式无效。')
}
module.exports = { renderFormat, validateFormat }

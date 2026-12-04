import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const execute = promisify(execFile)
export async function officePdf(scratch, ext, bytes) {
  if (process.platform !== 'win32' || !['.docx', '.xlsx', '.pptx'].includes(ext))
    throw new Error('此操作需要 Windows 版 Microsoft Office。')
  const temp = await mkdtemp(path.join(scratch, 'office-'))
  try {
    const input = path.join(temp, 'source' + ext),
      output = path.join(temp, 'result.pdf')
    await writeFile(input, bytes, { flag: 'wx' })
    const worker = fileURLToPath(new URL('../dist/native/PMFlow.OfficeWorker.exe', import.meta.url))
    try {
      await execute(worker, [ext], {
        cwd: temp,
        windowsHide: true,
        timeout: 90000,
        maxBuffer: 32000,
      })
    } catch (e) {
      throw new Error(
        'Office 导出失败，请检查对应 Office 应用能否打开。' +
          String(e.stderr || e.message).slice(0, 450),
      )
    }
    const pdf = await readFile(output)
    if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Office 未返回有效的 PDF。')
    return pdf
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
  }
}

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
if (process.platform === 'win32') {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const framework = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET')
  const csc = ['Framework64', 'Framework']
    .map((dir) => path.join(framework, dir, 'v4.0.30319', 'csc.exe'))
    .find(existsSync)
  if (!csc) throw new Error('构建 Office Worker 需要 Windows .NET Framework 4.x 编译器。')
  const dir = path.join(root, 'dist', 'native')
  mkdirSync(dir, { recursive: true })
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:exe',
      '/optimize+',
      '/platform:anycpu',
      '/reference:Microsoft.CSharp.dll',
      '/out:' + path.join(dir, 'PMFlow.OfficeWorker.exe'),
      path.join(root, 'native', 'windows-worker', 'OfficeExport.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )
}

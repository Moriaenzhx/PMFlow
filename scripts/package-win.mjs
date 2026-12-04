import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { build } from 'esbuild'

if (process.platform !== 'win32') throw new Error('请在 Windows 上构建 Windows 便携版。')
const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const runtime = path.dirname(require('electron'))
const dest = path.join(root, 'release', 'PMFlow-win-' + process.arch)
const app = path.join(dest, 'resources', 'app')

async function fileHash(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function shouldCopyRuntime(source, target) {
  if (path.basename(source) === 'default_app.asar') return false
  const stat = await fs.stat(source)
  if (!stat.isFile()) return true
  try {
    if ((await fs.stat(target)).size !== stat.size) return true
  } catch (error) {
    if (error.code === 'ENOENT') return true
    throw error
  }
  // A running Windows process can keep its runtime DLLs mapped between builds.
  const [sourceHash, targetHash] = await Promise.all([fileHash(source), fileHash(target)])
  return sourceHash !== targetHash
}

function isSharingError(error) {
  return ['EACCES', 'EPERM', 'EBUSY'].includes(error.code)
}

async function installExecutable(staged, target, previous) {
  try {
    await fs.rename(staged, target)
  } catch (error) {
    if (!isSharingError(error)) throw error
    // Windows lets an open executable keep running under a new name.
    await fs.rename(target, previous)
    try {
      await fs.rename(staged, target)
    } catch (installError) {
      await fs.rename(previous, target)
      throw installError
    }
  }
}

async function packageExecutable() {
  const exe = NtExecutable.from(await fs.readFile(path.join(runtime, 'electron.exe')))
  const resources = NtExecutableResource.from(exe)
  const ico = Data.IconFile.from(await fs.readFile(path.join(root, 'dist', 'PMFlow.ico')))
  const frames = ico.icons.map(({ data }) => data)
  const groups = Resource.IconGroupEntry.fromEntries(resources.entries)
  // Replace the application's primary icon in every language it ships.
  const primary = groups.length
    ? groups.filter(({ id }) => id === groups[0].id)
    : [{ id: 1, lang: 0 }]
  for (const { id, lang } of primary)
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, id, lang, frames)
  resources.outputResource(exe)

  const staged = path.join(dest, '.PMFlow-' + randomUUID() + '.tmp')
  const target = path.join(dest, 'PMFlow.exe')
  const previous = path.join(path.dirname(dest), '.' + path.basename(dest) + '.previous')
  try {
    await fs.writeFile(staged, Buffer.from(exe.generate()), { flag: 'wx' })
    if (await shouldCopyRuntime(staged, target)) await installExecutable(staged, target, previous)
  } finally {
    await fs.rm(staged, { force: true })
  }
  // A later build can clear this backup after the old process exits.
  try {
    await fs.rm(previous, { force: true })
  } catch (error) {
    if (!isSharingError(error)) throw error
  }
}

await fs.mkdir(app, { recursive: true })
await packageExecutable()
for (const file of await fs.readdir(runtime)) {
  if (file === 'electron.exe') continue
  await fs.cp(path.join(runtime, file), path.join(dest, file), {
    recursive: true,
    filter: shouldCopyRuntime,
  })
}
for (const folder of ['dist', 'desktop', 'shared'])
  await fs.cp(path.join(root, folder), path.join(app, folder), { recursive: true })
// The portable app has no npm installation. Bundle the native document writers for Electron's Node runtime.
await build({
  entryPoints: [path.join(root, 'desktop', 'flow-formats.cjs')],
  outfile: path.join(app, 'desktop', 'flow-formats.cjs'),
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  bundle: true,
  legalComments: 'eof',
})
// Retain only files from the current Vite build in the packaged assets directory.
const assets = path.join(app, 'dist', 'assets')
const currentAssets = new Set(await fs.readdir(path.join(root, 'dist', 'assets')))
for (const file of await fs.readdir(assets, { withFileTypes: true })) {
  if (
    file.isFile() &&
    !currentAssets.has(file.name) &&
    /^index-[\w-]+\.(?:js|css)$/.test(file.name)
  )
    await fs.unlink(path.join(assets, file.name))
}
const { name, productName, version, main, type, description } = JSON.parse(
  await fs.readFile(path.join(root, 'package.json'), 'utf8'),
)
await fs.writeFile(
  path.join(app, 'package.json'),
  JSON.stringify({ name, productName, version, main, type, description }, null, 2),
)
process.stdout.write(path.join(dest, 'PMFlow.exe') + '\n')

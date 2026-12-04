import { safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { serviceURL } from './service.mjs'

export function createVault(folder, normalize = serviceURL) {
  const fileFor = (url) =>
    path.join(folder, createHash('sha256').update(normalize(url)).digest('hex') + '.key')
  return {
    async save(url, secret) {
      if (typeof secret !== 'string' || secret.length > 12000) throw new Error('API 密钥格式无效。')
      const file = fileFor(url)
      if (!secret) {
        await unlink(file).catch((e) => {
          if (e.code !== 'ENOENT') throw e
        })
        return
      }
      if (!(await safeStorage.isAsyncEncryptionAvailable()))
        throw new Error('操作系统安全存储暂不可用。')
      const encrypted = await safeStorage.encryptStringAsync(secret)
      const temp = file + '.' + randomUUID()
      await writeFile(temp, encrypted, { mode: 0o600 })
      await rename(temp, file)
    },
    async read(url) {
      let bytes
      try {
        bytes = await readFile(fileFor(url))
      } catch (e) {
        if (e.code === 'ENOENT') return ''
        throw e
      }
      return (await safeStorage.decryptStringAsync(bytes)).result
    },
  }
}

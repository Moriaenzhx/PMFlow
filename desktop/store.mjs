import { DatabaseSync } from 'node:sqlite'
import { entries } from '../shared/search.mjs'

const collections = [
  'sources',
  'insights',
  'requirements',
  'schemas',
  'artifacts',
  'reviews',
  'decisions',
  'tasks',
  'changes',
  'releases',
  'metrics',
  'knowledge',
  'runs',
]
export function openStore(filename) {
  const db = new DatabaseSync(filename)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;')
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace(singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL, header TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS objects(space_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE, collection TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(space_id,collection,id));
  `)
  let fts = true
  try {
    db.exec(
      "CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(space_id UNINDEXED, id UNINDEXED, page UNINDEXED, title, body, tokenize='trigram')",
    )
  } catch {
    fts = false
    db.exec(
      'CREATE TABLE IF NOT EXISTS search_index(space_id TEXT,id TEXT,page TEXT,title TEXT,body TEXT)',
    )
  }
  const header = db.prepare('SELECT revision,header FROM workspace WHERE singleton=1')
  const productRows = db.prepare('SELECT data FROM products ORDER BY position')
  const objectRows = db.prepare(
    'SELECT collection,data FROM objects WHERE space_id=? ORDER BY position',
  )
  const insertProduct = db.prepare('INSERT INTO products VALUES(?,?,?)')
  const insertObject = db.prepare('INSERT INTO objects VALUES(?,?,?,?,?)')
  const insertIndex = db.prepare(
    'INSERT INTO search_index(space_id,id,page,title,body) VALUES(?,?,?,?,?)',
  )
  let cache = new Map()
  function load() {
    const row = header.get()
    if (!row) return { revision: 0, data: null }
    const spaces = productRows.all().map((raw) => {
      const space = JSON.parse(raw.data)
      for (const key of collections) space[key] = []
      for (const obj of objectRows.all(space.id)) space[obj.collection].push(JSON.parse(obj.data))
      return space
    })
    cache = new Map(spaces.map((s, i) => [s.id, JSON.stringify([i, s])]))
    return { revision: row.revision, data: { ...JSON.parse(row.header), spaces } }
  }
  function save(expected, data) {
    if (
      data?.format !== 1 ||
      !Array.isArray(data.spaces) ||
      !data.spaces.some((s) => s.id === data.activeId)
    )
      throw new Error('工作区数据格式无效。')
    db.exec('BEGIN IMMEDIATE')
    try {
      const rev = header.get()?.revision || 0
      if (rev !== expected) throw new Error('工作区已在其他窗口更新，请重新载入后再试。')
      const next = new Map()
      data.spaces.forEach((space, i) => {
        const serialized = JSON.stringify([i, space])
        next.set(space.id, serialized)
        if (cache.get(space.id) === serialized) return
        const meta = { ...space }
        for (const key of collections) delete meta[key]
        db.prepare('DELETE FROM search_index WHERE space_id=?').run(space.id)
        db.prepare('DELETE FROM products WHERE id=?').run(space.id)
        insertProduct.run(space.id, i, JSON.stringify(meta))
        for (const key of collections)
          space[key].forEach((item, pos) =>
            insertObject.run(space.id, key, item.id, pos, JSON.stringify(item)),
          )
        for (const r of entries(space)) insertIndex.run(space.id, r.id, r.page, r.title, r.text)
      })
      for (const id of cache.keys())
        if (!next.has(id)) {
          db.prepare('DELETE FROM products WHERE id=?').run(id)
          db.prepare('DELETE FROM search_index WHERE space_id=?').run(id)
        }
      const { spaces, ...rest } = data
      db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?,?)').run(rev + 1, JSON.stringify(rest))
      db.exec('COMMIT')
      cache = next
      return rev + 1
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function search(spaceId, term) {
    const q = term.trim().slice(0, 300)
    if (!q) return []
    const columns = 'SELECT id,page,title,body FROM search_index'
    const rows =
      fts && [...q].length >= 3
        ? db
            .prepare(
              columns +
                ' WHERE search_index MATCH ? AND space_id=? ORDER BY CASE WHEN instr(lower(title),lower(?))>0 THEN 0 ELSE 1 END,rank LIMIT 40',
            )
            .all('"' + q.replaceAll('"', '""') + '"', spaceId, q)
        : db
            .prepare(
              columns +
                ' WHERE space_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(body),lower(?))>0) ORDER BY CASE WHEN instr(lower(title),lower(?))>0 THEN 0 ELSE 1 END LIMIT 40',
            )
            .all(spaceId, q, q, q)
    return rows.map(({ body, ...rest }) => {
      const pos = Math.max(0, body.toLowerCase().indexOf(q.toLowerCase()) - 16)
      return { ...rest, snippet: body.slice(pos, pos + 96).replace(/\s+/g, ' ') }
    })
  }
  return { load, save, search, close: () => db.close() }
}

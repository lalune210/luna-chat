/**
 * รันเซิร์ฟเวอร์ซิงค์บน Node (>= 22.18) ด้วย SQLite ในตัว (node:sqlite)
 *   PORT=8787 DB_PATH=./data/luna-sync.db node src/node.ts
 * ถ้ามีโฟลเดอร์แอปที่ build แล้ว (STATIC_DIR, ค่าเริ่มต้น luna-chat/dist) จะเสิร์ฟตัวแอปด้วย
 * → เปิดได้ทั้งแอปและซิงค์จากที่อยู่เดียว
 */
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createApp, UPSERT_SQL, PULL_SQL, type Store, type WireChange } from './app.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dbPath = resolve(process.env.DB_PATH ?? resolve(here, '../data/luna-sync.db'))
mkdirSync(dirname(dbPath), { recursive: true })
const db = new DatabaseSync(dbPath)
db.exec('PRAGMA journal_mode = WAL;')
db.exec(readFileSync(resolve(here, '../schema.sql'), 'utf8'))
const upsert = db.prepare(UPSERT_SQL)
const pull = db.prepare(PULL_SQL)

const store: Store = {
  async push(space, changes: WireChange[]) {
    db.exec('BEGIN')
    try {
      for (const ch of changes) upsert.run(space, ch.t, ch.id, ch.u, ch.d ? 1 : 0, ch.p)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return changes.length
  },
  async pull(space, since, limit) {
    return { changes: pull.all(space, since, limit) as never }
  },
}

const app = createApp(() => store)
const staticDir = resolve(process.env.STATIC_DIR ?? resolve(here, '../../dist'))
if (existsSync(staticDir)) {
  const root = staticDir
  app.use('/*', serveStatic({ root }))
  app.get('*', serveStatic({ root, path: 'index.html' }))
}

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? '0.0.0.0' }, (info) => {
  console.log(`Luna Chat sync server: http://localhost:${info.port}  (db: ${dbPath})`)
  if (existsSync(staticDir)) console.log(`เสิร์ฟแอปจาก ${staticDir}`)
})

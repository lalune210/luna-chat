import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'

export interface WireChange {
  t: string
  id: string
  u: number
  d: 0 | 1
  p: string
}

export interface Store {
  push(space: string, changes: WireChange[]): Promise<number>
  pull(space: string, since: number, limit: number): Promise<{ changes: (WireChange & { seq: number })[] }>
}

const TABLES = new Set(['characters', 'chats', 'messages', 'notes'])
const PAGE = 500

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createApp(getStore: (c: unknown) => Store) {
  const app = new Hono()
  app.use('/api/*', cors({ origin: (o) => o || '*', allowHeaders: ['Content-Type', 'Authorization'], allowMethods: ['GET', 'POST', 'OPTIONS'], maxAge: 86400 }))
  app.use('/api/sync', bodyLimit({ maxSize: 8 * 1024 * 1024 }))

  app.get('/api/health', (c) => c.json({ ok: true, app: 'luna-chat-sync', version: 1 }))

  app.post('/api/sync', async (c) => {
    const auth = c.req.header('Authorization') ?? ''
    const token = auth.replace(/^Bearer\s+/i, '')
    if (!/^[0-9a-f]{64}$/.test(token)) return c.json({ error: 'invalid token' }, 401)
    // เก็บเฉพาะค่าแฮชของ token เป็นชื่อ space
    const space = await sha256Hex('luna-space:' + token)

    const body = (await c.req.json().catch(() => null)) as { since: number | null; changes: WireChange[] } | null
    if (!body || !Array.isArray(body.changes)) return c.json({ error: 'bad request' }, 400)
    const changes = body.changes.filter(
      (x) => x && TABLES.has(x.t) && typeof x.id === 'string' && x.id.length <= 100 && Number.isFinite(x.u) && typeof x.p === 'string',
    )
    const store = getStore(c)
    if (changes.length) await store.push(space, changes)

    if (body.since === null || body.since === undefined) return c.json({ cursor: null, changes: [], more: false, accepted: changes.length })
    const since = Math.max(0, Number(body.since) || 0)
    const { changes: out } = await store.pull(space, since, PAGE)
    const cursor = out.length ? out[out.length - 1].seq : since
    return c.json({
      cursor,
      more: out.length === PAGE,
      changes: out.map(({ t, id, u, d, p }) => ({ t, id, u, d, p })),
    })
  })
  return app
}

export const UPSERT_SQL = `INSERT INTO records (space, tbl, id, u, d, p, seq)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records WHERE space = ?1))
ON CONFLICT (space, tbl, id) DO UPDATE SET u = excluded.u, d = excluded.d, p = excluded.p, seq = excluded.seq
WHERE excluded.u > records.u`

export const PULL_SQL = `SELECT tbl AS t, id, u, d, p, seq FROM records WHERE space = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3`

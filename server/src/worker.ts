/** Cloudflare Worker + D1 (ดู wrangler.toml และ README) */
import { createApp, UPSERT_SQL, PULL_SQL, type Store } from './app.ts'

interface Env {
  DB: D1Database
}
// ชนิดขั้นต่ำของ D1 (ไม่ต้องติดตั้ง @cloudflare/workers-types)
interface D1Database {
  prepare(sql: string): { bind(...v: unknown[]): D1Stmt }
  batch(stmts: D1Stmt[]): Promise<unknown>
}
interface D1Stmt {
  all<T = unknown>(): Promise<{ results: T[] }>
}

function d1Store(env: Env): Store {
  return {
    async push(space, changes) {
      const stmts = changes.map((ch) => env.DB.prepare(UPSERT_SQL).bind(space, ch.t, ch.id, ch.u, ch.d ? 1 : 0, ch.p))
      for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50))
      return changes.length
    },
    async pull(space, since, limit) {
      const { results } = await env.DB.prepare(PULL_SQL).bind(space, since, limit).all()
      return { changes: results as never }
    },
  }
}

const app = createApp((c) => d1Store((c as { env: Env }).env))
export default app

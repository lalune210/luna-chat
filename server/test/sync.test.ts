// ทดสอบ API ซิงค์แบบง่าย: node test/sync.test.ts (ต้องรันเซิร์ฟเวอร์อยู่ที่ SYNC_URL)
import assert from 'node:assert/strict'
const URL_ = process.env.SYNC_URL ?? 'http://localhost:8787'
const token = 'a'.repeat(64)
const post = async (body: unknown, tk = token) => {
  const r = await fetch(URL_ + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify(body) })
  return { status: r.status, json: await r.json() }
}
const id = 'test-' + Date.now()
assert.equal((await post({ since: 0, changes: [] }, 'bad')).status, 401)
const start = (await post({ since: 0, changes: [] })).json.cursor
await post({ since: null, changes: [{ t: 'notes', id, u: 100, d: 0, p: 'v1' }] })
let r = await post({ since: start, changes: [] })
assert.equal(r.json.changes.find((c: { id: string }) => c.id === id).p, 'v1')
// เก่ากว่า → ไม่ทับ
await post({ since: null, changes: [{ t: 'notes', id, u: 50, d: 0, p: 'old' }] })
// ใหม่กว่า → ทับ
await post({ since: null, changes: [{ t: 'notes', id, u: 200, d: 1, p: 'v2' }] })
r = await post({ since: start, changes: [] })
const rec = r.json.changes.find((c: { id: string }) => c.id === id)
assert.equal(rec.p, 'v2')
assert.equal(rec.d, 1)
// space อื่นมองไม่เห็น
const other = await post({ since: 0, changes: [] }, 'b'.repeat(64))
assert.ok(!other.json.changes.some((c: { id: string }) => c.id === id))
console.log('✓ sync API tests passed')

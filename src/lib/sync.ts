/**
 * ซิงค์ข้อมูลข้ามอุปกรณ์ (ไม่บังคับ) — 2 แบบ
 *  1) GitHub Gist ส่วนตัว (แนะนำ ไม่ต้องมีเซิร์ฟเวอร์): เก็บทุกระเบียนที่เข้ารหัสแล้วไว้ในไฟล์เดียวของ secret gist
 *  2) เซิร์ฟเวอร์ของตัวเอง (ขั้นสูง): ดูโฟลเดอร์ server/
 * ทั้งสองแบบ:
 * - "รหัสซิงค์" (passphrase) → กุญแจ AES-GCM (เข้ารหัสในเครื่องก่อนส่ง ปลายทางอ่านเนื้อหาไม่ได้)
 * - รวมข้อมูลแบบ last-write-wins ต่อระเบียน (เทียบ updatedAt) การลบส่งต่อเป็น tombstone
 * - token / API key / การตั้งค่า ไม่ถูกซิงค์
 */
import { useSyncExternalStore } from 'react'
import { db, now, table } from './db'
import { getSettings, syncConfigured } from './settings'
import { SYNC_TABLES, type BaseRecord, type TableName } from './types'

interface WireChange {
  t: TableName
  id: string
  u: number
  d: 0 | 1
  p: string
}

export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'error'
  lastSync?: number
  error?: string
  pushed?: number
  pulled?: number
}

let status: SyncStatus = { state: syncConfigured() ? 'idle' : 'off' }
const listeners = new Set<() => void>()
function setStatus(s: Partial<SyncStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l())
}
export function useSyncStatus() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => status,
  )
}

// ---------- crypto ----------
const enc = new TextEncoder()
const dec = new TextDecoder()

interface Keys {
  token: string
  key: CryptoKey
  pass: string
}
let cachedKeys: Keys | undefined

async function pbkdf2(pass: string, salt: string, usage: 'bits' | 'key') {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits', 'deriveKey'])
  const params = { name: 'PBKDF2', salt: enc.encode(salt), iterations: 150_000, hash: 'SHA-256' }
  if (usage === 'bits') return crypto.subtle.deriveBits(params, base, 256)
  return crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function getKeys(pass: string): Promise<Keys> {
  if (cachedKeys?.pass === pass) return cachedKeys
  const bits = (await pbkdf2(pass, 'luna-chat/space/v1', 'bits')) as ArrayBuffer
  const token = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('')
  const key = (await pbkdf2(pass, 'luna-chat/key/v1', 'key')) as CryptoKey
  cachedKeys = { token, key, pass }
  return cachedKeys
}

function b64(buf: Uint8Array) {
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}
function unb64(s: string) {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function encrypt(key: CryptoKey, obj: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))))
  const all = new Uint8Array(iv.length + ct.length)
  all.set(iv)
  all.set(ct, iv.length)
  return b64(all)
}
async function decrypt(key: CryptoKey, payload: string) {
  const all = unb64(payload)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12))
  return JSON.parse(dec.decode(pt))
}

export let applyingRemote = false

/** นำระเบียนจากอุปกรณ์อื่นมาใส่ในเครื่อง (เฉพาะที่ใหม่กว่า) คืนจำนวนที่อัปเดต */
async function applyRemote(byTable: Map<TableName, BaseRecord[]>): Promise<number> {
  let n = 0
  await db.transaction('rw', db.characters, db.chats, db.messages, db.notes, async () => {
    applyingRemote = true
    try {
      for (const [t, recs] of byTable) {
        const tb = table(t)
        const local = await tb.bulkGet(recs.map((r) => r.id))
        const winners = recs.filter((r, i) => !local[i] || (local[i]!.updatedAt ?? 0) < r.updatedAt)
        if (winners.length) await tb.bulkPut(winners)
        n += winners.length
      }
    } finally {
      applyingRemote = false
    }
  })
  return n
}

function wrongPass(): Error {
  return new Error('ถอดรหัสไม่ได้ — รหัสซิงค์ไม่ตรงกับอุปกรณ์อื่น')
}

// =====================================================================
// โหมด 1: GitHub Gist
// =====================================================================
export const GIST_DESCRIPTION = 'Luna Chat sync (encrypted) — do not edit'
export const GIST_FILE = 'luna-chat-sync.json'
const GH = 'https://api.github.com'

interface GistFile {
  app: 'luna-chat'
  v: 1
  /** ใช้ตรวจว่ารหัสซิงค์ถูกต้อง */
  check: string
  updatedAt: number
  /** key = "<table>:<id>" */
  records: Record<string, { u: number; d: 0 | 1; p: string }>
}

async function gh(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(path.startsWith('http') ? path : GH + path, {
    ...init,
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (res.status === 401) throw new Error('GitHub token ไม่ถูกต้องหรือหมดอายุ')
  if (res.status === 403 || res.status === 429) {
    const msg = await res.text().catch(() => '')
    throw new Error(msg.includes('rate limit') ? 'GitHub จำกัดจำนวนครั้ง กรุณารอสักครู่' : 'token ไม่มีสิทธิ์ gist (ต้องเลือกสิทธิ์ Gists: Read and write)')
  }
  return res
}

function gistIdKey(token: string) {
  return 'luna-chat:gist-id:' + token.slice(-8)
}

/** หา gist เดิม (ตาม description + ชื่อไฟล์) หรือสร้างใหม่แบบ secret */
async function findOrCreateGist(token: string, key: CryptoKey): Promise<string> {
  const cached = localStorage.getItem(gistIdKey(token))
  if (cached) {
    const r = await gh(token, `/gists/${cached}`, { method: 'GET' })
    if (r.ok) return cached
  }
  for (let page = 1; page <= 10; page++) {
    const r = await gh(token, `/gists?per_page=100&page=${page}`)
    if (!r.ok) throw new Error(`อ่านรายการ gist ไม่ได้ (${r.status})`)
    const list = (await r.json()) as { id: string; description: string | null; files: Record<string, unknown> }[]
    const hit = list.find((g) => g.description === GIST_DESCRIPTION && g.files[GIST_FILE])
    if (hit) {
      localStorage.setItem(gistIdKey(token), hit.id)
      return hit.id
    }
    if (list.length < 100) break
  }
  const empty: GistFile = { app: 'luna-chat', v: 1, check: await encrypt(key, 'luna-check'), updatedAt: Date.now(), records: {} }
  const r = await gh(token, '/gists', {
    method: 'POST',
    body: JSON.stringify({ description: GIST_DESCRIPTION, public: false, files: { [GIST_FILE]: { content: JSON.stringify(empty) } } }),
  })
  if (!r.ok) throw new Error(`สร้าง gist ไม่ได้ (${r.status})`)
  const g = (await r.json()) as { id: string }
  localStorage.setItem(gistIdKey(token), g.id)
  return g.id
}

async function readGist(token: string, id: string): Promise<GistFile> {
  const r = await gh(token, `/gists/${id}`)
  if (r.status === 404) {
    localStorage.removeItem(gistIdKey(token))
    throw new Error('ไม่พบ gist (อาจถูกลบ) — กดซิงค์อีกครั้งเพื่อสร้างใหม่')
  }
  if (!r.ok) throw new Error(`อ่าน gist ไม่ได้ (${r.status})`)
  const g = (await r.json()) as { files: Record<string, { content?: string; truncated?: boolean; raw_url?: string }> }
  const f = g.files[GIST_FILE]
  if (!f) throw new Error('gist ไม่มีไฟล์ข้อมูลซิงค์')
  let content = f.content ?? ''
  if (f.truncated && f.raw_url) {
    // ไฟล์ใหญ่ (>1MB) API จะตัดเนื้อหา ต้องดึงจาก raw_url
    const raw = await fetch(f.raw_url, { cache: 'no-store' })
    if (!raw.ok) throw new Error('ดาวน์โหลดไฟล์ซิงค์ไม่ได้')
    content = await raw.text()
  }
  const data = JSON.parse(content || '{}') as GistFile
  data.records ??= {}
  return data
}

async function doGistSync(): Promise<{ pushed: number; pulled: number }> {
  const s = getSettings()
  const token = s.gistToken.trim()
  const { key } = await getKeys(s.syncPassphrase)
  const id = await findOrCreateGist(token, key)

  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await readGist(token, id)
    if (remote.check) {
      try {
        if ((await decrypt(key, remote.check)) !== 'luna-check') throw 0
      } catch {
        throw wrongPass()
      }
    } else {
      remote.check = await encrypt(key, 'luna-check')
    }

    // 1) ดึง: ระเบียนบน gist ที่ใหม่กว่าในเครื่อง
    const byTable = new Map<TableName, BaseRecord[]>()
    const localIndex = new Map<string, number>()
    for (const t of SYNC_TABLES) {
      const rows = await table(t).toArray()
      for (const r of rows) localIndex.set(`${t}:${r.id}`, r.updatedAt ?? 0)
    }
    for (const [k, rec] of Object.entries(remote.records)) {
      const lu = localIndex.get(k)
      if (lu !== undefined && lu >= rec.u) continue
      const t = k.slice(0, k.indexOf(':')) as TableName
      if (!SYNC_TABLES.includes(t)) continue
      let obj: BaseRecord
      try {
        obj = (await decrypt(key, rec.p)) as BaseRecord
      } catch {
        throw wrongPass()
      }
      if (!byTable.has(t)) byTable.set(t, [])
      byTable.get(t)!.push(obj)
    }
    const pulled = byTable.size ? await applyRemote(byTable) : 0

    // 2) ส่ง: ระเบียนในเครื่องที่ใหม่กว่าบน gist
    let pushed = 0
    for (const t of SYNC_TABLES) {
      const rows = await table(t).toArray()
      for (const r of rows) {
        if (!r.updatedAt) continue // ค่าเริ่มต้นที่ยังไม่เคยแก้ไข ไม่ต้องส่ง
        const k = `${t}:${r.id}`
        const cur = remote.records[k]
        if (cur && cur.u >= r.updatedAt) continue
        // ระเบียนที่ถูกลบ เก็บแค่ tombstone ขนาดเล็กเพื่อประหยัดพื้นที่
        const payload = r.deleted
          ? { id: r.id, createdAt: r.createdAt, updatedAt: r.updatedAt, deleted: true, ...('chatId' in r ? { chatId: (r as { chatId: string }).chatId } : {}) }
          : r
        remote.records[k] = { u: r.updatedAt, d: r.deleted ? 1 : 0, p: await encrypt(key, payload) }
        pushed++
      }
    }
    if (!pushed) return { pushed, pulled }

    // ป้องกันการเขียนทับกันระหว่างอุปกรณ์: ถ้า gist ถูกแก้ระหว่างนี้ ให้รวมใหม่อีกรอบ
    const latest = await readGist(token, id)
    if ((latest.updatedAt ?? 0) !== (remote.updatedAt ?? 0) && attempt < 2) continue

    remote.updatedAt = Date.now()
    remote.app = 'luna-chat'
    remote.v = 1
    const r = await gh(token, `/gists/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(remote) } } }),
    })
    if (!r.ok) throw new Error(`บันทึก gist ไม่ได้ (${r.status})`)
    return { pushed, pulled }
  }
  return { pushed: 0, pulled: 0 }
}

// =====================================================================
// โหมด 2: เซิร์ฟเวอร์ของตัวเอง (server/)
// =====================================================================
function stateKey(url: string, token: string) {
  return `luna-chat:sync:${url}:${token.slice(0, 12)}`
}
function loadState(k: string): { cursor: number; lastPush: number } {
  try {
    return { cursor: 0, lastPush: 0, ...JSON.parse(localStorage.getItem(k) || '{}') }
  } catch {
    return { cursor: 0, lastPush: 0 }
  }
}

async function post(url: string, token: string, body: unknown) {
  const res = await fetch(url.replace(/\/+$/, '') + '/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`เซิร์ฟเวอร์ซิงค์ตอบกลับ ${res.status}`)
  return (await res.json()) as { cursor: number; changes: WireChange[]; more: boolean }
}

async function doServerSync(): Promise<{ pushed: number; pulled: number }> {
  const s = getSettings()
  const { token, key } = await getKeys(s.syncPassphrase)
  const sk = stateKey(s.syncUrl, token)
  const st = loadState(sk)
  const startTs = now()

  const outgoing: WireChange[] = []
  for (const t of SYNC_TABLES) {
    const rows = await table(t).where('updatedAt').above(st.lastPush).toArray()
    for (const r of rows) outgoing.push({ t, id: r.id, u: r.updatedAt, d: r.deleted ? 1 : 0, p: await encrypt(key, r) })
  }
  for (let i = 0; i < outgoing.length; i += 100) {
    await post(s.syncUrl, token, { since: null, changes: outgoing.slice(i, i + 100) })
  }
  st.lastPush = startTs

  let pulled = 0
  for (;;) {
    const res = await post(s.syncUrl, token, { since: st.cursor, changes: [] })
    const byTable = new Map<TableName, BaseRecord[]>()
    for (const c of res.changes) {
      let rec: BaseRecord
      try {
        rec = (await decrypt(key, c.p)) as BaseRecord
      } catch {
        throw wrongPass()
      }
      if (!byTable.has(c.t)) byTable.set(c.t, [])
      byTable.get(c.t)!.push(rec)
    }
    pulled += await applyRemote(byTable)
    st.cursor = res.cursor
    if (!res.more) break
  }
  localStorage.setItem(sk, JSON.stringify(st))
  return { pushed: outgoing.length, pulled }
}

// =====================================================================
let inflight: Promise<void> | null = null
let again = false

/** ซิงค์ทันที (ถ้ากำลังซิงค์อยู่ จะซิงค์ซ้ำอีกรอบหลังรอบปัจจุบันเสร็จ) */
export function syncNow(): Promise<void> {
  if (inflight) {
    again = true
    return inflight.then(() => syncNow())
  }
  again = false
  inflight = doSync().finally(() => {
    inflight = null
  })
  return inflight.then(() => {
    if (again) return syncNow()
  })
}

async function doSync() {
  const s = getSettings()
  if (!syncConfigured(s)) {
    setStatus({ state: 'off' })
    return
  }
  if (!navigator.onLine) {
    setStatus({ state: 'error', error: 'ออฟไลน์อยู่ จะซิงค์เมื่อกลับมาออนไลน์' })
    return
  }
  setStatus({ state: 'syncing', error: undefined })
  try {
    const r = s.syncMode === 'gist' ? await doGistSync() : await doServerSync()
    setStatus({ state: 'idle', lastSync: Date.now(), ...r })
  } catch (e) {
    setStatus({ state: 'error', error: (e as Error).message })
  }
}

// ---------- auto sync ----------
let timer: ReturnType<typeof setTimeout> | undefined
export function scheduleSync(delay = 4000) {
  const s = getSettings()
  if (!s.autoSync || !syncConfigured(s)) return
  clearTimeout(timer)
  timer = setTimeout(() => syncNow(), delay)
}

export function startAutoSync() {
  for (const t of SYNC_TABLES) {
    const tb = table(t)
    tb.hook('creating', () => {
      if (!applyingRemote) scheduleSync()
    })
    tb.hook('updating', () => {
      if (!applyingRemote) scheduleSync()
    })
  }
  scheduleSync(500)
  setInterval(() => {
    if (document.visibilityState === 'visible') scheduleSync(0)
  }, 60_000)
  window.addEventListener('online', () => scheduleSync(500))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(500)
  })
}

export function resetSyncState() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith('luna-chat:sync:') || k.startsWith('luna-chat:gist-id:'))
    .forEach((k) => localStorage.removeItem(k))
  cachedKeys = undefined
}

export function refreshSyncStatus() {
  setStatus({ state: syncConfigured() ? 'idle' : 'off', error: undefined })
}

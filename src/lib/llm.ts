import { getSettings, isLunaAI, type Settings } from './settings'
import type { Character, Message, Note } from './types'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const READING_RULES = `กติกาภาษา:
- ตอบเป็นภาษาไทยเป็นหลัก เว้นแต่ผู้ใช้ขอภาษาอื่น
- เมื่อมีคำ วลี หรือประโยคภาษาต่างประเทศ (เช่น จีน ญี่ปุ่น เกาหลี อังกฤษ) ให้แสดง: ตัวเขียนต้นฉบับ → คำอ่าน (พินอินพร้อมวรรณยุกต์สำหรับจีน, โรมาจิ/คานะสำหรับญี่ปุ่น, การถอดเสียงสำหรับเกาหลี, IPA หรือคำอ่านแบบไทยสำหรับอังกฤษ) → คำอ่านภาษาไทย → คำแปลภาษาไทย
- ใช้ Markdown ได้ (หัวข้อ รายการ ตาราง ตัวหนา)`

export function buildSystemPrompt(character: Character, chatTitle: string, note?: Note, s: Settings = getSettings()) {
  const parts = [character.systemPrompt.trim()]
  if (s.readingAids) parts.push(READING_RULES)
  parts.push(
    `บริบท: นี่คือแชทหัวข้อ "${chatTitle}" ซึ่งแยกเป็นอิสระจากแชทอื่นทั้งหมด ให้อ้างอิงเฉพาะข้อมูลในแชทนี้เท่านั้น`,
  )
  if (note?.summary) {
    parts.push(`สรุปสิ่งที่คุยกันก่อนหน้าในแชทนี้ (ใช้เป็นความจำ):\n${note.summary}\n${note.keyPoints.map((k) => '- ' + k).join('\n')}`)
  }
  return parts.join('\n\n')
}

export function buildContext(system: string, history: Message[], s: Settings = getSettings()): ChatMsg[] {
  const recent = history.filter((m) => !m.error && m.role !== 'system').slice(-Math.max(2, s.contextMessages))
  return [{ role: 'system', content: system }, ...recent.map((m) => ({ role: m.role, content: m.content }) as ChatMsg)]
}

function endpoint(s: Settings) {
  return s.baseUrl.replace(/\/+$/, '') + '/chat/completions'
}

function headers(s: Settings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (s.apiKey) h.Authorization = `Bearer ${s.apiKey}`
  if (s.provider === 'openrouter') {
    h['HTTP-Referer'] = location.origin
    h['X-Title'] = 'Luna Chat'
  }
  return h
}

/** ข้อผิดพลาดที่แสดงข้อความภาษาไทยที่อ่านเข้าใจได้ */
async function httpError(res: Response): Promise<Error> {
  const text = await res.text().catch(() => '')
  let msg = ''
  try {
    const j = JSON.parse(text)
    msg = j?.error?.message ?? (typeof j?.error === 'string' ? j.error : '')
  } catch {
    /* ไม่ใช่ JSON */
  }
  if (!msg) {
    if (res.status === 401 || res.status === 403) msg = 'API key ไม่ถูกต้องหรือไม่มีสิทธิ์ ตรวจสอบในหน้า “ตั้งค่า”'
    else if (res.status === 429) msg = 'เรียกใช้ AI บ่อยเกินไปหรือเครดิตหมด กรุณารอสักครู่แล้วลองใหม่'
    else if (res.status >= 500) msg = 'เซิร์ฟเวอร์ AI ขัดข้องชั่วคราว กรุณาลองใหม่'
    else msg = text.slice(0, 200)
  }
  return new Error(`AI ตอบกลับผิดพลาด (${res.status}) ${msg}`.trim())
}

function friendlyNetworkError(e: unknown): Error {
  if (e instanceof TypeError || (e instanceof Error && /fetch|network|load failed/i.test(e.message))) {
    return new Error(navigator.onLine ? 'เชื่อมต่อ AI ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตหรือการตั้งค่า AI' : 'ออฟไลน์อยู่ — ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อคุยกับ AI (ยังดูแชทและบันทึกเดิมได้)')
  }
  return e instanceof Error ? e : new Error(String(e))
}

function lunaExtras(s: Settings, task?: 'summary') {
  return isLunaAI(s) && task ? { luna_task: task } : {}
}

export async function streamChat(
  messages: ChatMsg[],
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const s = getSettings()

  const res = await fetch(endpoint(s), {
    method: 'POST',
    headers: headers(s),
    body: JSON.stringify({ model: s.model, messages, temperature: s.temperature, stream: true }),
    signal,
  }).catch((e) => {
    throw friendlyNetworkError(e)
  })
  if (!res.ok || !res.body) throw await httpError(res)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let full = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const line of lines) {
      const t = line.trim()
      if (!t.startsWith('data:')) continue
      const data = t.slice(5).trim()
      if (data === '[DONE]') continue
      try {
        const j = JSON.parse(data)
        const delta = j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.message?.content ?? ''
        if (delta) {
          full += delta
          onDelta(full)
        }
      } catch {
        /* บรรทัดไม่สมบูรณ์ */
      }
    }
  }
  return full
}

export async function complete(messages: ChatMsg[], opts: { json?: boolean; model?: string; task?: 'summary' } = {}): Promise<string> {
  const s = getSettings()
  const body: Record<string, unknown> = {
    model: opts.model || s.summaryModel || s.model,
    messages,
    temperature: 0.3,
    ...lunaExtras(s, opts.task),
  }
  if (opts.json) body.response_format = { type: 'json_object' }
  const post = () =>
    fetch(endpoint(s), { method: 'POST', headers: headers(s), body: JSON.stringify(body) }).catch((e) => {
      throw friendlyNetworkError(e)
    })
  let res = await post()
  if (!res.ok && opts.json && res.status !== 429) {
    // บางผู้ให้บริการไม่รองรับ response_format ลองใหม่โดยไม่ใส่
    delete body.response_format
    res = await post()
  }
  if (!res.ok) throw await httpError(res)
  const j = await res.json()
  return j.choices?.[0]?.message?.content ?? ''
}

export async function testConnection(): Promise<string> {
  const s = getSettings()
  const out = await complete([{ role: 'user', content: 'ตอบสั้น ๆ ว่า "เชื่อมต่อสำเร็จ"' }], { model: s.model })
  return out.trim() || 'เชื่อมต่อสำเร็จ (ไม่มีข้อความตอบกลับ)'
}

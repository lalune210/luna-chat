import { getSettings, isMock, type Settings } from './settings'
import type { Character, Message, Note } from './types'
import { detectLanguages, langLabel } from './lang'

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

export async function streamChat(
  messages: ChatMsg[],
  onDelta: (text: string) => void,
  signal?: AbortSignal,
  opts: { character?: Character } = {},
): Promise<string> {
  const s = getSettings()
  if (isMock(s)) return mockStream(messages, onDelta, signal, opts.character)

  const res = await fetch(endpoint(s), {
    method: 'POST',
    headers: headers(s),
    body: JSON.stringify({ model: s.model, messages, temperature: s.temperature, stream: true }),
    signal,
  })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw new Error(`AI ตอบกลับผิดพลาด (${res.status}) ${text.slice(0, 300)}`)
  }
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

export async function complete(messages: ChatMsg[], opts: { json?: boolean; model?: string } = {}): Promise<string> {
  const s = getSettings()
  const body: Record<string, unknown> = {
    model: opts.model || s.summaryModel || s.model,
    messages,
    temperature: 0.3,
  }
  if (opts.json) body.response_format = { type: 'json_object' }
  let res = await fetch(endpoint(s), { method: 'POST', headers: headers(s), body: JSON.stringify(body) })
  if (!res.ok && opts.json) {
    // บางผู้ให้บริการไม่รองรับ response_format ลองใหม่โดยไม่ใส่
    delete body.response_format
    res = await fetch(endpoint(s), { method: 'POST', headers: headers(s), body: JSON.stringify(body) })
  }
  if (!res.ok) throw new Error(`AI ตอบกลับผิดพลาด (${res.status})`)
  const j = await res.json()
  return j.choices?.[0]?.message?.content ?? ''
}

export async function testConnection(): Promise<string> {
  const s = getSettings()
  if (isMock(s)) return 'โหมดสาธิตพร้อมใช้งาน'
  const out = await complete([{ role: 'user', content: 'ตอบสั้น ๆ ว่า "เชื่อมต่อสำเร็จ"' }], { model: s.model })
  return out.trim() || 'เชื่อมต่อสำเร็จ (ไม่มีข้อความตอบกลับ)'
}

// ---------------- โหมดสาธิต ----------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function mockStream(messages: ChatMsg[], onDelta: (t: string) => void, signal?: AbortSignal, character?: Character) {
  const last = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const text = mockReply(character?.id ?? 'custom', last, character?.name ?? 'ผู้ช่วย')
  let out = ''
  const tokens = text.match(/[\s\S]{1,3}/g) ?? []
  for (const tk of tokens) {
    if (signal?.aborted) break
    out += tk
    onDelta(out)
    await sleep(12)
  }
  return out
}

function foreignBlock(user: string) {
  const langs = detectLanguages(user).filter((l) => l !== 'th')
  if (!langs.length) return ''
  return `\n\n**คำอ่านและคำแปล** (ตัวอย่างโหมดสาธิต — ภาษาที่พบ: ${langs.map(langLabel).join(', ')})\n\n| ต้นฉบับ | คำอ่าน | คำแปลไทย |\n|---|---|---|\n| 你好 | nǐ hǎo (หนี่ ห่าว) | สวัสดี |\n\n> เมื่อเชื่อมต่อ AI จริง ระบบจะแสดงคำอ่านและคำแปลของข้อความที่คุณพิมพ์`
}

function mockReply(id: string, user: string, name: string): string {
  const topic = user.length > 60 ? user.slice(0, 60) + '…' : user
  const fb = foreignBlock(user)
  switch (id) {
    case 'loon':
      return `เข้าใจโจทย์แล้วครับ: **“${topic}”**\n\n### ขั้นตอนที่แนะนำ\n1. **กำหนดเป้าหมายให้ชัด** — ระบุว่าผลลัพธ์ที่ต้องการคืออะไร วัดผลอย่างไร (เพื่อให้ตัดสินใจได้ตรงจุด)\n2. **รวบรวมข้อมูลที่มี** — แยกข้อเท็จจริงออกจากความรู้สึก\n3. **เลือกทางที่ดีที่สุด 1–2 ทาง** — เทียบต้นทุน เวลา และความเสี่ยง\n4. **ลงมือทำขั้นแรกภายในวันนี้** — ทำสิ่งเล็กที่สุดที่ทำได้ทันที\n\n**สรุปสั้น:** เริ่มจากเป้าหมายที่วัดได้ แล้วค่อยเลือกวิธีครับ${fb}\n\n_(โหมดสาธิต — ตั้งค่า AI ได้ที่หน้า “ตั้งค่า”)_`
    case 'luna':
      return `ลูน่าฟังอยู่นะคะ 💜 เรื่อง **“${topic}”** ฟังดูเป็นสิ่งที่สำคัญกับคุณมากเลย ความรู้สึกที่เกิดขึ้นเป็นเรื่องปกติค่ะ\n\n**มุมมองด้านจิตใจ**\n- ลองถามตัวเองว่า ลึก ๆ แล้วเราต้องการอะไรจากสถานการณ์นี้ (การยอมรับ ความปลอดภัย หรือความเข้าใจ)\n\n**การวางตัวที่แนะนำ**\n- สื่อสารด้วยประโยคแบบ “ฉันรู้สึก… เมื่อ… เพราะ…” แทนการกล่าวโทษ\n- ตัวอย่าง: _“เรารู้สึกกังวลนิดหน่อยตอนที่… อยากคุยกันให้เข้าใจตรงกันนะ”_\n\nอยากเล่าเพิ่มไหมคะ ว่าอีกฝ่ายเป็นใครกับเรา?${fb}\n\n_(โหมดสาธิต)_`
    case 'double':
      return `ฮู้ ๆ มาวิเคราะห์ **“${topic}”** กัน 🦉\n\n### มุมมอง\n| มุม | ข้อสังเกต |\n|---|---|\n| ตัวคุณ | ได้อะไร เสียอะไร |\n| คนรอบข้าง | ใครได้รับผลกระทบบ้าง |\n| ระยะสั้น vs ระยะยาว | ผลอาจไม่เหมือนกัน |\n\n### ผลสะท้อน\n- ✅ ด้านบวก: โอกาสเติบโต / ได้เรียนรู้\n- ⚠️ ด้านลบ: ความเสี่ยงด้านเวลาและความสัมพันธ์\n\n### จุดที่ควรระวัง\n- สมมติฐานที่ยังไม่ได้ตรวจสอบ\n\n**ข้อสังเกต:** ไม่มีทางเลือกไหนสมบูรณ์ เลือกทางที่รับผลเสียได้มากที่สุด${fb}\n\n_(โหมดสาธิต)_`
    case 'creator':
      return `ไอเดียน่าสนใจมาก! ✨ **“${topic}”**\n\n**สิ่งที่รู้แล้ว:** หัวข้อหลักของไอเดีย\n**สิ่งที่ยังขาด:** เป้าหมาย กลุ่มผู้ใช้ ข้อจำกัด\n\nขอถามต่ออีกนิดนะ:\n1. ไอเดียนี้ทำเพื่อใคร? (ตัวเอง / ลูกค้า / ชุมชน)\n2. อยากให้ผลลัพธ์ออกมาเป็นแบบไหน? (แอป / สินค้า / เรื่องเล่า / กิจกรรม)\n3. มีงบหรือเวลาจำกัดแค่ไหน?\n\nตอบคร่าว ๆ ก็ได้ เดี๋ยวเราค่อย ๆ ขัดเกลากัน${fb}\n\n_(โหมดสาธิต)_`
    default:
      return `(${name}) รับทราบเรื่อง **“${topic}”** แล้ว นี่คือคำตอบตัวอย่างจากโหมดสาธิต เมื่อเชื่อมต่อ AI จริง ตัวละครนี้จะตอบตามบุคลิกที่คุณกำหนดไว้${fb}`
  }
}

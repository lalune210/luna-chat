import { db, now, uid, chatMessages } from './db'
import { complete } from './llm'
import { getSettings, isMock } from './settings'
import { detectLanguages } from './lang'
import type { Note, Message, Character, Chat } from './types'

interface SummaryJSON {
  title?: string
  topic?: string
  summary?: string
  keyPoints?: string[]
  tags?: string[]
  languages?: string[]
}

const running = new Set<string>()

export async function getAutoNote(chatId: string): Promise<Note | undefined> {
  const notes = await db.notes.where('chatId').equals(chatId).toArray()
  return notes.find((n) => n.kind === 'auto' && !n.deleted)
}

function transcript(msgs: Message[], character: Character) {
  return msgs
    .filter((m) => !m.error)
    .map((m) => `${m.role === 'user' ? 'ผู้ใช้' : character.name}: ${m.content.slice(0, 2000)}`)
    .join('\n')
}

function parseJSON(text: string): SummaryJSON {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { summary: text.trim() }
  try {
    return JSON.parse(m[0])
  } catch {
    return { summary: text.trim() }
  }
}

function mockSummary(msgs: Message[], chat: Chat, character: Character): SummaryJSON {
  const userMsgs = msgs.filter((m) => m.role === 'user')
  const first = userMsgs[0]?.content ?? chat.title
  const clip = (s: string, n = 80) => (s.length > n ? s.slice(0, n) + '…' : s).replace(/\n/g, ' ')
  return {
    title: clip(first, 40),
    topic: clip(first, 40),
    summary: `คุยกับ${character.name} เรื่อง "${clip(first)}" รวม ${userMsgs.length} คำถาม ${character.name}ให้คำแนะนำตามแนวทาง: ${character.tagline}`,
    keyPoints: userMsgs.slice(-5).map((m) => 'ผู้ใช้ถาม: ' + clip(m.content, 60)),
    tags: [character.name, 'สาธิต'],
  }
}

/**
 * สรุปแชทและบันทึกเป็นโน้ต
 * - auto: อัปเดตโน้ตสรุปหลักของแชท (1 แชท = 1 โน้ตอัตโนมัติ)
 * - manual: สร้างโน้ตใหม่แยก (ภาพรวม ณ ตอนนั้น)
 */
export async function summarizeChat(chatId: string, mode: 'auto' | 'manual' = 'auto'): Promise<Note | undefined> {
  const key = chatId + mode
  if (running.has(key)) return
  running.add(key)
  try {
    const chat = await db.chats.get(chatId)
    if (!chat || chat.deleted) return
    const character = await db.characters.get(chat.characterId)
    if (!character) return
    const msgs = (await chatMessages(chatId)).filter((m) => !m.error)
    if (!msgs.some((m) => m.role === 'user')) return
    const prev = await getAutoNote(chatId)

    let data: SummaryJSON
    if (isMock()) {
      data = mockSummary(msgs, chat, character)
    } else {
      const since = mode === 'auto' && prev ? msgs.slice(Math.max(0, (chat.summarizedCount ?? 0) - 2)) : msgs
      const prompt = `สรุปบทสนทนาต่อไปนี้เป็นภาษาไทย เพื่อเก็บเป็นบันทึกที่ค้นหาได้ภายหลัง
ตอบเป็น JSON เท่านั้น รูปแบบ:
{"title": "ชื่อบันทึกสั้น ๆ ไม่เกิน 40 ตัวอักษร", "topic": "หัวข้อ/เรื่องราวหลัก", "summary": "สรุป 2-6 ประโยค ครอบคลุมปัญหา คำแนะนำ และข้อสรุป", "keyPoints": ["ประเด็นสำคัญ/คำแนะนำ/สิ่งที่ต้องทำ ข้อละ 1 บรรทัด"], "tags": ["แท็กภาษาไทย 2-6 คำ"], "languages": ["รหัสภาษา ISO เช่น th, en, zh, ja ที่ปรากฏในบทสนทนา"]}
ถ้ามีคำศัพท์ภาษาต่างประเทศสำคัญ ให้ใส่ใน keyPoints พร้อมคำอ่านและคำแปล`
      const prevText = prev && mode === 'auto' ? `\n\nสรุปเดิม (ให้รวมกับข้อมูลใหม่):\n${prev.summary}\n${prev.keyPoints.join('\n')}` : ''
      const out = await complete(
        [
          { role: 'system', content: prompt },
          { role: 'user', content: `ตัวละคร: ${character.name}\nหัวข้อแชท: ${chat.title}${prevText}\n\nบทสนทนา:\n${transcript(since, character)}` },
        ],
        { json: true },
      )
      data = parseJSON(out)
    }

    // ตรวจภาษาจากข้อความของผู้ใช้ (ข้อความตอบของ AI มักมีศัพท์อังกฤษปน ทำให้คลาดเคลื่อน)
    const detected = detectLanguages(msgs.filter((m) => m.role === 'user').map((m) => m.content).join('\n'))
    const languages = Array.from(new Set([...(data.languages ?? []).map((l) => l.toLowerCase().slice(0, 5)), ...detected])).filter(Boolean)
    const t = now()
    const base = {
      chatId,
      characterId: chat.characterId,
      title: (data.title || chat.title).slice(0, 80),
      topic: data.topic || chat.title,
      summary: data.summary || '',
      keyPoints: (data.keyPoints ?? []).filter(Boolean).slice(0, 12),
      tags: Array.from(new Set((data.tags ?? []).map((tg) => tg.replace(/^#/, '').trim()).filter(Boolean))).slice(0, 8),
      languages,
      messageCount: msgs.length,
      updatedAt: t,
    }

    let note: Note
    if (mode === 'auto' && prev) {
      // รวมแท็กเดิม (รวมถึงแท็กที่ผู้ใช้เพิ่มเอง) กับแท็กใหม่
      note = { ...prev, ...base, tags: Array.from(new Set([...prev.tags, ...base.tags])).slice(0, 12) }
    } else {
      note = { id: uid(), kind: mode, createdAt: t, ...base }
    }
    await db.notes.put(note)
    const patch: Partial<Chat> = { summarizedCount: msgs.length, updatedAt: now() }
    if (chat.titleAuto && data.title) {
      patch.title = data.title.slice(0, 60)
      patch.titleAuto = false
    }
    await db.chats.update(chatId, patch)
    return note
  } finally {
    running.delete(key)
  }
}

export function maybeAutoSummarize(chatId: string) {
  if (!getSettings().autoSummary) return
  summarizeChat(chatId, 'auto').catch((e) => console.warn('สรุปไม่สำเร็จ', e))
}

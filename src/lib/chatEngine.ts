/** จัดการการส่งข้อความและสตรีมคำตอบ แยกตามแชท (สลับแชทระหว่างตอบได้ ไม่ปนกัน) */
import { useSyncExternalStore } from 'react'
import { db, now, uid, chatMessages, softDelete } from './db'
import { buildContext, buildSystemPrompt, streamChat } from './llm'
import { getAutoNote, maybeAutoSummarize } from './summarize'
import { getSettings } from './settings'

interface StreamState {
  text: string
  controller: AbortController
}
const streams = new Map<string, StreamState>()
const ls = new Set<() => void>()
let version = 0
const emit = () => {
  version++
  ls.forEach((l) => l())
}

export function useStream(chatId: string): StreamState | undefined {
  useSyncExternalStore(
    (cb) => {
      ls.add(cb)
      return () => ls.delete(cb)
    },
    () => version,
  )
  return streams.get(chatId)
}

export function stopStream(chatId: string) {
  streams.get(chatId)?.controller.abort()
}

export async function sendMessage(chatId: string, text: string) {
  const t = now()
  await db.messages.add({ id: uid(), chatId, role: 'user', content: text, createdAt: t, updatedAt: t })
  await db.chats.update(chatId, { lastMessageAt: t, updatedAt: now() })
  await respond(chatId)
}

export async function regenerate(chatId: string) {
  const msgs = await chatMessages(chatId)
  const last = msgs[msgs.length - 1]
  if (last?.role === 'assistant') await softDelete('messages', last.id)
  await respond(chatId)
}

async function respond(chatId: string) {
  if (streams.has(chatId)) return
  const chat = await db.chats.get(chatId)
  if (!chat) return
  const character = await db.characters.get(chat.characterId)
  if (!character) return
  const history = await chatMessages(chatId)
  const s = getSettings()
  // ถ้าบทสนทนายาวเกินหน้าต่างบริบท ให้แนบสรุปของ "แชทนี้" เป็นความจำ
  const note = history.length > s.contextMessages ? await getAutoNote(chatId) : undefined
  const system = buildSystemPrompt(character, chat.title, note, s)
  const ctx = buildContext(system, history, s)

  const controller = new AbortController()
  const st: StreamState = { text: '', controller }
  streams.set(chatId, st)
  emit()
  let content = ''
  let error = false
  try {
    content = await streamChat(
      ctx,
      (full) => {
        st.text = full
        emit()
      },
      controller.signal,
      { character },
    )
  } catch (e) {
    if (controller.signal.aborted) content = st.text
    else {
      error = true
      content = `⚠️ ${(e as Error).message}\n\nตรวจสอบการตั้งค่า AI ได้ที่หน้า “ตั้งค่า”`
    }
  } finally {
    streams.delete(chatId)
    emit()
  }
  if (!content.trim()) return
  const t = now()
  await db.messages.add({ id: uid(), chatId, role: 'assistant', content, error, createdAt: t, updatedAt: t })
  await db.chats.update(chatId, { lastMessageAt: t, updatedAt: now() })
  if (!error) maybeAutoSummarize(chatId)
}

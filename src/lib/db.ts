import Dexie, { type Table } from 'dexie'
import type { Character, Chat, Message, Note, TableName, BaseRecord } from './types'

export class LunaDB extends Dexie {
  characters!: Table<Character, string>
  chats!: Table<Chat, string>
  messages!: Table<Message, string>
  notes!: Table<Note, string>

  constructor() {
    super('luna-chat')
    this.version(1).stores({
      characters: 'id, updatedAt, order',
      chats: 'id, characterId, updatedAt, lastMessageAt',
      messages: 'id, chatId, updatedAt, [chatId+createdAt]',
      notes: 'id, chatId, characterId, updatedAt, createdAt, *tags, *languages',
    })
  }
}

export const db = new LunaDB()

export function uid(): string {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/** เวลาแบบเพิ่มขึ้นเสมอ (กันกรณีบันทึกหลายครั้งในมิลลิวินาทีเดียว) */
let lastTs = 0
export function now(): number {
  const t = Date.now()
  lastTs = t > lastTs ? t : lastTs + 1
  return lastTs
}

export function table(name: TableName): Table<BaseRecord, string> {
  return db.table(name)
}

export async function touch<T extends BaseRecord>(name: TableName, id: string, patch: Partial<T>) {
  await table(name).update(id, { ...patch, updatedAt: now() } as never)
}

/** ลบแบบ tombstone เพื่อให้การซิงค์ส่งต่อการลบไปยังอุปกรณ์อื่นได้ */
export async function softDelete(name: TableName, id: string) {
  await table(name).update(id, { deleted: true, updatedAt: now() } as never)
}

export async function deleteChat(chatId: string) {
  await db.transaction('rw', db.chats, db.messages, db.notes, async () => {
    const t = now()
    await db.chats.update(chatId, { deleted: true, updatedAt: t })
    await db.messages.where('chatId').equals(chatId).modify({ deleted: true, updatedAt: t })
    await db.notes.where('chatId').equals(chatId).modify({ deleted: true, updatedAt: t })
  })
}

export async function chatMessages(chatId: string): Promise<Message[]> {
  const list = await db.messages
    .where('[chatId+createdAt]')
    .between([chatId, Dexie.minKey], [chatId, Dexie.maxKey])
    .toArray()
  return list.filter((m) => !m.deleted)
}

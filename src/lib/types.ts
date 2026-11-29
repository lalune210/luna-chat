export interface BaseRecord {
  id: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

export interface Character extends BaseRecord {
  name: string
  nameEn?: string
  emoji: string
  color: string
  /** URL รูป (เช่น /characters/loon.png) หรือ data URL ที่ผู้ใช้อัปโหลด */
  avatar?: string
  tagline: string
  description: string
  systemPrompt: string
  greeting: string
  isDefault?: boolean
  order?: number
}

export interface Chat extends BaseRecord {
  title: string
  characterId: string
  pinned?: boolean
  archived?: boolean
  lastMessageAt: number
  /** จำนวนข้อความที่ถูกสรุปแล้วล่าสุด */
  summarizedCount?: number
  titleAuto?: boolean
}

export type Role = 'user' | 'assistant' | 'system'

export interface Message extends BaseRecord {
  chatId: string
  role: Role
  content: string
  error?: boolean
}

export interface Note extends BaseRecord {
  chatId: string
  characterId: string
  kind: 'auto' | 'manual'
  title: string
  topic: string
  summary: string
  keyPoints: string[]
  tags: string[]
  languages: string[]
  messageCount: number
}

export type TableName = 'characters' | 'chats' | 'messages' | 'notes'
export const SYNC_TABLES: TableName[] = ['characters', 'chats', 'messages', 'notes']

import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import type { Character } from './types'

export function useCharacters(): Character[] {
  return (
    useLiveQuery(async () => {
      const list = await db.characters.toArray()
      return list.filter((c) => !c.deleted).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.createdAt - b.createdAt)
    }) ?? []
  )
}

export function useCharacterMap(): Map<string, Character> {
  const list = useLiveQuery(() => db.characters.toArray()) ?? []
  return new Map(list.map((c) => [c.id, c]))
}

export function useChats() {
  return (
    useLiveQuery(async () => {
      const list = await db.chats.toArray()
      return list.filter((c) => !c.deleted).sort((a, b) => b.lastMessageAt - a.lastMessageAt)
    }) ?? []
  )
}

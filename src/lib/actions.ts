import { db, now, uid } from './db'
import type { Character, Chat } from './types'
import { go } from './router'

export async function createChat(character: Character): Promise<Chat> {
  const t = now()
  const chat: Chat = {
    id: uid(),
    title: `คุยกับ${character.name}`,
    characterId: character.id,
    createdAt: t,
    updatedAt: t,
    lastMessageAt: t,
    titleAuto: true,
  }
  await db.transaction('rw', db.chats, db.messages, async () => {
    await db.chats.add(chat)
    if (character.greeting)
      await db.messages.add({ id: uid(), chatId: chat.id, role: 'assistant', content: character.greeting, createdAt: t, updatedAt: t })
  })
  go('chat/' + chat.id)
  return chat
}

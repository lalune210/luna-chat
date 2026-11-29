import { db, table } from './db'
import { SYNC_TABLES, type BaseRecord } from './types'

export async function exportBackup(): Promise<Blob> {
  const data: Record<string, unknown> = { app: 'luna-chat', version: 1, exportedAt: new Date().toISOString() }
  for (const t of SYNC_TABLES) data[t] = await table(t).toArray()
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
}

export async function importBackup(file: File): Promise<number> {
  const data = JSON.parse(await file.text())
  if (data.app !== 'luna-chat') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอปนี้')
  let n = 0
  await db.transaction('rw', db.characters, db.chats, db.messages, db.notes, async () => {
    for (const t of SYNC_TABLES) {
      const recs = (data[t] ?? []) as BaseRecord[]
      const local = await table(t).bulkGet(recs.map((r) => r.id))
      const winners = recs.filter((r, i) => !local[i] || local[i]!.updatedAt < r.updatedAt)
      await table(t).bulkPut(winners)
      n += winners.length
    }
  })
  return n
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export async function exportNotesMarkdown(): Promise<Blob> {
  const notes = (await db.notes.toArray()).filter((n) => !n.deleted).sort((a, b) => b.updatedAt - a.updatedAt)
  const chars = new Map((await db.characters.toArray()).map((c) => [c.id, c.name]))
  const md = notes
    .map(
      (n) =>
        `## ${n.title}\n\n- ตัวละคร: ${chars.get(n.characterId) ?? '-'}\n- วันที่: ${new Date(n.updatedAt).toLocaleString('th-TH')}\n- แท็ก: ${n.tags.join(', ')}\n- ภาษา: ${n.languages.join(', ')}\n\n${n.summary}\n\n${n.keyPoints.map((k) => '- ' + k).join('\n')}\n`,
    )
    .join('\n---\n\n')
  return new Blob([`# บันทึกสรุป Luna Chat\n\n${md}`], { type: 'text/markdown' })
}

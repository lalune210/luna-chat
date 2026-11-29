import { useLiveQuery } from 'dexie-react-hooks'
import { useCharacters, useCharacterMap } from '../lib/hooks'
import { Avatar } from '../components/Avatar'
import { createChat } from '../lib/actions'
import { db } from '../lib/db'
import { NoteCard } from './NotesView'
import { go } from '../lib/router'

export function HomeView() {
  const characters = useCharacters()
  const charMap = useCharacterMap()
  const recentNotes =
    useLiveQuery(async () => (await db.notes.orderBy('updatedAt').reverse().limit(12).toArray()).filter((n) => !n.deleted).slice(0, 4)) ?? []
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'อรุณสวัสดิ์' : hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนค่ำ'
  const leads = ['loon', 'luna', 'double'].map((id) => charMap.get(id)).filter((c) => c && !c.deleted)

  return (
    <div className="page home">
      <div className="hero">
        <div className="hero-avatars">
          {leads.map((c) => (
            <Avatar key={c!.id} character={c} size={72} ring />
          ))}
        </div>
        <h1>{greet} 🌙</h1>
        <p className="muted">วันนี้อยากคุยกับใคร? แต่ละแชทแยกเรื่องกันชัดเจน และทุกบทสนทนาจะถูกสรุปเก็บไว้ให้ค้นหาได้ภายหลัง</p>
      </div>

      <div className="char-grid compact">
        {characters.map((c) => (
          <button key={c.id} className="start-card" onClick={() => createChat(c)} style={{ ['--accent' as string]: c.color }}>
            <Avatar character={c} size={56} />
            <div>
              <strong>{c.name}</strong>
              <p className="muted small">{c.tagline}</p>
            </div>
            <span className="go">เริ่มคุย →</span>
          </button>
        ))}
        <button className="start-card dashed" onClick={() => go('characters/new')}>
          <span className="avatar" style={{ width: 56, height: 56, fontSize: 26, background: 'var(--soft)' }}>
            ＋
          </span>
          <div>
            <strong>สร้างตัวละครใหม่</strong>
            <p className="muted small">บอกแนวตัวละคร แล้วให้ AI ช่วยสร้างบุคลิก</p>
          </div>
        </button>
      </div>

      {recentNotes.length > 0 && (
        <section>
          <div className="row between">
            <h3>📝 บันทึกล่าสุด</h3>
            <a href="#/notes">ดูทั้งหมด →</a>
          </div>
          <div className="note-grid">
            {recentNotes.map((n) => (
              <NoteCard key={n.id} note={n} character={charMap.get(n.characterId)} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

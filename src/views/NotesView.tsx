import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, softDelete, touch } from '../lib/db'
import { useCharacterMap, useChats } from '../lib/hooks'
import { Avatar } from '../components/Avatar'
import { Modal } from '../components/Modal'
import { go } from '../lib/router'
import { dayGroup, fmtDateTime } from '../lib/format'
import { langLabel } from '../lib/lang'
import { summarizeChat } from '../lib/summarize'
import { toast } from '../components/Toast'
import type { Character, Note } from '../lib/types'

type GroupBy = 'date' | 'character' | 'language' | 'chat' | 'tag'
const RANGES: [string, string][] = [
  ['all', 'ทั้งหมด'],
  ['1', 'วันนี้'],
  ['7', '7 วัน'],
  ['30', '30 วัน'],
  ['90', '3 เดือน'],
  ['custom', 'กำหนดเอง'],
]

export function NotesView({ chatFilter, openId }: { chatFilter?: string; openId?: string }) {
  const notes = useLiveQuery(async () => (await db.notes.toArray()).filter((n) => !n.deleted)) ?? []
  const charMap = useCharacterMap()
  const chats = useChats()
  const chatMap = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats])

  const [q, setQ] = useState('')
  const [charId, setCharId] = useState('')
  const [langs, setLangs] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [range, setRange] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [groupBy, setGroupBy] = useState<GroupBy>('date')
  const [showFilters, setShowFilters] = useState(false)

  const allLangs = useMemo(() => count(notes.flatMap((n) => n.languages)), [notes])
  const allTags = useMemo(() => count(notes.flatMap((n) => n.tags)), [notes])

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    let min = 0
    let max = Infinity
    if (range === 'custom') {
      if (from) min = new Date(from).getTime()
      if (to) max = new Date(to).getTime() + 86400000
    } else if (range !== 'all') {
      const d = new Date()
      d.setHours(0, 0, 0, 0)
      min = d.getTime() - (Number(range) - 1) * 86400000
    }
    return notes
      .filter((n) => {
        if (chatFilter && n.chatId !== chatFilter) return false
        if (charId && n.characterId !== charId) return false
        if (langs.length && !langs.some((l) => n.languages.includes(l))) return false
        if (tags.length && !tags.every((t) => n.tags.includes(t))) return false
        if (n.updatedAt < min || n.updatedAt > max) return false
        if (query) {
          const hay = [n.title, n.topic, n.summary, ...n.keyPoints, ...n.tags, chatMap.get(n.chatId)?.title ?? '', charMap.get(n.characterId)?.name ?? '']
            .join(' ')
            .toLowerCase()
          return query.split(/\s+/).every((w) => hay.includes(w))
        }
        return true
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [notes, q, charId, langs, tags, range, from, to, chatFilter, chatMap, charMap])

  const groups = useMemo(() => {
    const m = new Map<string, Note[]>()
    const add = (k: string, n: Note) => (m.get(k) ?? m.set(k, []).get(k)!).push(n)
    for (const n of filtered) {
      if (groupBy === 'date') add(dayGroup(n.updatedAt), n)
      else if (groupBy === 'character') add(charMap.get(n.characterId)?.name ?? 'ไม่ทราบ', n)
      else if (groupBy === 'chat') add(chatMap.get(n.chatId)?.title ?? 'แชทถูกลบ', n)
      else if (groupBy === 'language') (n.languages.length ? n.languages : ['other']).forEach((l) => add(langLabel(l), n))
      else (n.tags.length ? n.tags : ['ไม่มีแท็ก']).forEach((t) => add('#' + t, n))
    }
    return [...m.entries()]
  }, [filtered, groupBy, charMap, chatMap])

  const open = openId ? notes.find((n) => n.id === openId) : undefined
  const toggle = (arr: string[], v: string, set: (a: string[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
  const activeFilters = (charId ? 1 : 0) + langs.length + tags.length + (range !== 'all' ? 1 : 0)

  return (
    <div className="page">
      <header className="page-head">
        <button className="icon-btn mobile-only" onClick={() => go('')}>
          ←
        </button>
        <h2>📚 บันทึกสรุป</h2>
        <span className="muted">{filtered.length} รายการ</span>
      </header>

      {chatFilter && (
        <div className="filter-banner">
          เฉพาะแชท: <strong>{chatMap.get(chatFilter)?.title ?? '—'}</strong>
          <button className="link-btn" onClick={() => go('notes')}>
            ล้าง
          </button>
          <button className="link-btn" onClick={() => go('chat/' + chatFilter)}>
            เปิดแชท →
          </button>
        </div>
      )}

      <div className="row gap wrap">
        <input className="search grow" placeholder="🔍 ค้นหาในบันทึก: หัวข้อ เนื้อหา แท็ก…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={'btn' + (showFilters ? ' on' : '')} onClick={() => setShowFilters(!showFilters)}>
          ตัวกรอง{activeFilters ? ` (${activeFilters})` : ''}
        </button>
        <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} aria-label="จัดกลุ่ม">
          <option value="date">จัดกลุ่ม: ช่วงเวลา</option>
          <option value="character">จัดกลุ่ม: ตัวละคร</option>
          <option value="chat">จัดกลุ่ม: แชท/เรื่อง</option>
          <option value="language">จัดกลุ่ม: ภาษา</option>
          <option value="tag">จัดกลุ่ม: แท็ก</option>
        </select>
      </div>

      {showFilters && (
        <div className="filters card">
          <label>ตัวละคร</label>
          <div className="chips">
            <button className={'chip' + (!charId ? ' on' : '')} onClick={() => setCharId('')}>
              ทั้งหมด
            </button>
            {[...charMap.values()]
              .filter((c) => !c.deleted)
              .map((c) => (
                <button key={c.id} className={'chip' + (charId === c.id ? ' on' : '')} onClick={() => setCharId(charId === c.id ? '' : c.id)}>
                  {c.emoji} {c.name}
                </button>
              ))}
          </div>
          <label>ช่วงเวลา</label>
          <div className="chips">
            {RANGES.map(([v, l]) => (
              <button key={v} className={'chip' + (range === v ? ' on' : '')} onClick={() => setRange(v)}>
                {l}
              </button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="row gap">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /> ถึง <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
          {allLangs.length > 0 && (
            <>
              <label>ภาษาที่พบ</label>
              <div className="chips">
                {allLangs.map(([l, n]) => (
                  <button key={l} className={'chip' + (langs.includes(l) ? ' on' : '')} onClick={() => toggle(langs, l, setLangs)}>
                    {langLabel(l)} <small>{n}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {allTags.length > 0 && (
            <>
              <label>แท็ก</label>
              <div className="chips">
                {allTags.slice(0, 40).map(([t, n]) => (
                  <button key={t} className={'chip' + (tags.includes(t) ? ' on' : '')} onClick={() => toggle(tags, t, setTags)}>
                    #{t} <small>{n}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {activeFilters > 0 && (
            <button
              className="link-btn"
              onClick={() => {
                setCharId('')
                setLangs([])
                setTags([])
                setRange('all')
              }}
            >
              ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>
      )}

      {notes.length === 0 && (
        <div className="empty">
          <div style={{ fontSize: 48 }}>📝</div>
          ยังไม่มีบันทึก — เมื่อคุยกับตัวละคร ระบบจะสรุปและบันทึกไว้ที่นี่โดยอัตโนมัติ
        </div>
      )}
      {notes.length > 0 && filtered.length === 0 && <div className="empty">ไม่พบบันทึกที่ตรงกับเงื่อนไข</div>}

      {groups.map(([label, list]) => (
        <section key={label}>
          <div className="group-label">
            {label} <small className="muted">({list.length})</small>
          </div>
          <div className="note-grid">
            {list.map((n) => (
              <NoteCard key={label + n.id} note={n} character={charMap.get(n.characterId)} chatTitle={chatMap.get(n.chatId)?.title} highlight={q} />
            ))}
          </div>
        </section>
      ))}

      {open && <NoteDetail note={open} character={charMap.get(open.characterId)} chatTitle={chatMap.get(open.chatId)?.title} onClose={() => history.back()} />}
    </div>
  )
}

function count(arr: string[]): [string, number][] {
  const m = new Map<string, number>()
  arr.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1))
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

function Hl({ text, q }: { text: string; q?: string }) {
  const w = q?.trim().split(/\s+/)[0]
  if (!w) return <>{text}</>
  const i = text.toLowerCase().indexOf(w.toLowerCase())
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + w.length)}</mark>
      {text.slice(i + w.length)}
    </>
  )
}

export function NoteCard({
  note,
  character,
  chatTitle,
  compact,
  highlight,
}: {
  note: Note
  character?: Character
  chatTitle?: string
  compact?: boolean
  highlight?: string
}) {
  return (
    <article className={'note-card' + (compact ? ' compact' : '')} style={{ borderLeftColor: character?.color }} onClick={() => go('notes/' + note.id)}>
      <div className="row gap">
        {!compact && <Avatar character={character} size={28} />}
        <div className="grow">
          <strong>
            <Hl text={note.title} q={highlight} />
          </strong>
          <div className="muted small">
            {note.kind === 'auto' ? 'สรุปอัตโนมัติ' : 'บันทึกแยก'} · {fmtDateTime(note.updatedAt)}
            {!compact && chatTitle && chatTitle !== note.title ? ` · ${chatTitle}` : ''}
          </div>
        </div>
      </div>
      <p className="note-summary">
        <Hl text={note.summary} q={highlight} />
      </p>
      {compact && note.keyPoints.length > 0 && (
        <ul className="small">
          {note.keyPoints.slice(0, 5).map((k, i) => (
            <li key={i}>{k}</li>
          ))}
        </ul>
      )}
      <div className="chips">
        {note.languages.map((l) => (
          <span key={l} className="chip tiny lang">
            🌐 {langLabel(l)}
          </span>
        ))}
        {note.tags.slice(0, 6).map((t) => (
          <span key={t} className="chip tiny">
            #{t}
          </span>
        ))}
      </div>
    </article>
  )
}

function NoteDetail({ note, character, chatTitle, onClose }: { note: Note; character?: Character; chatTitle?: string; onClose: () => void }) {
  const [tagInput, setTagInput] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note.summary)
  const addTag = async () => {
    const t = tagInput.trim().replace(/^#/, '')
    if (!t) return
    await touch<Note>('notes', note.id, { tags: Array.from(new Set([...note.tags, t])) })
    setTagInput('')
  }
  return (
    <Modal title={note.title} onClose={onClose} wide>
      <div className="row gap">
        <Avatar character={character} size={40} />
        <div>
          <strong>{character?.name}</strong>
          <div className="muted small">
            แชท: {chatTitle ?? '—'} · {fmtDateTime(note.updatedAt)} · {note.messageCount} ข้อความ
          </div>
        </div>
      </div>
      {note.topic && (
        <p>
          <b>หัวข้อ:</b> {note.topic}
        </p>
      )}
      {editing ? (
        <textarea className="block" rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <p className="pre">{note.summary}</p>
      )}
      {note.keyPoints.length > 0 && (
        <>
          <h4>ประเด็นสำคัญ</h4>
          <ul>
            {note.keyPoints.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        </>
      )}
      <h4>ภาษาที่พบ</h4>
      <div className="chips">{note.languages.length ? note.languages.map((l) => <span key={l} className="chip lang">🌐 {langLabel(l)}</span>) : <span className="muted">—</span>}</div>
      <h4>แท็ก</h4>
      <div className="chips">
        {note.tags.map((t) => (
          <span key={t} className="chip">
            #{t}{' '}
            <button className="x" onClick={() => touch<Note>('notes', note.id, { tags: note.tags.filter((x) => x !== t) })}>
              ×
            </button>
          </span>
        ))}
        <input className="tag-input" placeholder="+ เพิ่มแท็ก" value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTag()} />
      </div>
      <div className="row gap wrap modal-actions">
        <button className="btn primary" onClick={() => go('chat/' + note.chatId)}>
          💬 ไปที่แชทนี้
        </button>
        {editing ? (
          <button
            className="btn"
            onClick={async () => {
              await touch<Note>('notes', note.id, { summary: draft })
              setEditing(false)
            }}
          >
            บันทึกการแก้ไข
          </button>
        ) : (
          <button className="btn" onClick={() => setEditing(true)}>
            ✏️ แก้ไขสรุป
          </button>
        )}
        {note.kind === 'auto' && (
          <button
            className="btn"
            onClick={async () => {
              await summarizeChat(note.chatId, 'auto')
              toast('อัปเดตสรุปแล้ว')
            }}
          >
            ↻ สรุปใหม่
          </button>
        )}
        <button
          className="btn danger"
          onClick={async () => {
            if (confirm('ลบบันทึกนี้?')) {
              await softDelete('notes', note.id)
              onClose()
            }
          }}
        >
          ลบ
        </button>
      </div>
    </Modal>
  )
}

import { useMemo, useState } from 'react'
import { useCharacters, useCharacterMap, useChats } from '../lib/hooks'
import { Avatar } from './Avatar'
import { go } from '../lib/router'
import { dayGroup, fmtTime } from '../lib/format'
import { createChat } from '../lib/actions'
import { Modal } from './Modal'
import { SyncBadge } from './SyncBadge'

export function Sidebar({ activeChatId }: { activeChatId?: string }) {
  const chats = useChats()
  const characters = useCharacters()
  const charMap = useCharacterMap()
  const [q, setQ] = useState('')
  const [charFilter, setCharFilter] = useState<string>('')
  const [showArchived, setShowArchived] = useState(false)
  const [picker, setPicker] = useState(false)

  const groups = useMemo(() => {
    const query = q.trim().toLowerCase()
    const list = chats.filter(
      (c) =>
        !!c.archived === showArchived &&
        (!charFilter || c.characterId === charFilter) &&
        (!query || c.title.toLowerCase().includes(query) || (charMap.get(c.characterId)?.name ?? '').includes(query)),
    )
    const out: [string, typeof list][] = []
    const pinned = list.filter((c) => c.pinned)
    if (pinned.length) out.push(['📌 ปักหมุด', pinned])
    for (const c of list.filter((c) => !c.pinned)) {
      const g = dayGroup(c.lastMessageAt)
      const last = out[out.length - 1]
      if (last && last[0] === g) last[1].push(c)
      else out.push([g, [c]])
    }
    return out
  }, [chats, q, charFilter, showArchived, charMap])

  const luna = charMap.get('luna')

  return (
    <aside className="sidebar">
      <div className="brand">
        <Avatar character={luna} size={36} />
        <div className="brand-text">
          <strong>Luna Chat</strong>
          <small>ห้องคุยหลายบทบาท</small>
        </div>
        <SyncBadge />
      </div>

      <button className="btn primary block" onClick={() => setPicker(true)}>
        ＋ แชทใหม่
      </button>

      <input className="search" placeholder="🔍 ค้นหาแชท…" value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="chips scroll-x">
        <button className={'chip' + (!charFilter ? ' on' : '')} onClick={() => setCharFilter('')}>
          ทั้งหมด
        </button>
        {characters.map((c) => (
          <button
            key={c.id}
            className={'chip' + (charFilter === c.id ? ' on' : '')}
            onClick={() => setCharFilter(charFilter === c.id ? '' : c.id)}
          >
            {c.emoji} {c.name}
          </button>
        ))}
      </div>

      <nav className="chat-list">
        {groups.length === 0 && (
          <div className="empty small">{showArchived ? 'ยังไม่มีแชทที่เก็บถาวร' : 'ยังไม่มีแชท กด “แชทใหม่” เพื่อเริ่มคุย'}</div>
        )}
        {groups.map(([label, list]) => (
          <div key={label}>
            <div className="group-label">{label}</div>
            {list.map((c) => {
              const ch = charMap.get(c.characterId)
              return (
                <a key={c.id} href={'#/chat/' + c.id} className={'chat-item' + (c.id === activeChatId ? ' active' : '')}>
                  <Avatar character={ch} size={34} />
                  <div className="chat-item-text">
                    <div className="row between">
                      <span className="title">{c.title}</span>
                      <small className="muted">{fmtTime(c.lastMessageAt)}</small>
                    </div>
                    <small className="muted">{ch?.name ?? 'ตัวละครถูกลบ'}</small>
                  </div>
                </a>
              )
            })}
          </div>
        ))}
      </nav>

      <button className="link-btn" onClick={() => setShowArchived(!showArchived)}>
        {showArchived ? '← กลับไปแชทปกติ' : '🗄️ ดูแชทที่เก็บถาวร'}
      </button>

      {picker && (
        <Modal title="เลือกตัวละครที่จะคุยด้วย" onClose={() => setPicker(false)}>
          <CharacterPicker
            onPick={(c) => {
              setPicker(false)
              createChat(c)
            }}
          />
        </Modal>
      )}
    </aside>
  )
}

export function CharacterPicker({ onPick }: { onPick: (c: ReturnType<typeof useCharacters>[number]) => void }) {
  const characters = useCharacters()
  return (
    <div className="picker">
      {characters.map((c) => (
        <button key={c.id} className="pick-card" onClick={() => onPick(c)} style={{ borderColor: c.color }}>
          <Avatar character={c} size={52} />
          <div>
            <strong>{c.name}</strong>
            <small className="muted"> {c.nameEn}</small>
            <p>{c.tagline}</p>
          </div>
        </button>
      ))}
      <button className="pick-card dashed" onClick={() => go('characters/new')}>
        <span className="avatar" style={{ width: 52, height: 52, fontSize: 26, background: 'var(--soft)' }}>
          ＋
        </span>
        <div>
          <strong>สร้างตัวละครใหม่</strong>
          <p>กำหนดบุคลิกเองตามที่ต้องการ</p>
        </div>
      </button>
    </div>
  )
}

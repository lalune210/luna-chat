import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, chatMessages, deleteChat, softDelete, touch } from '../lib/db'
import { Avatar } from '../components/Avatar'
import { Markdown } from '../components/Markdown'
import { go } from '../lib/router'
import { useStream, sendMessage, stopStream, regenerate } from '../lib/chatEngine'
import { summarizeChat } from '../lib/summarize'
import { useSettings, isMock } from '../lib/settings'
import { fmtDateTime, fmtTime } from '../lib/format'
import { toast } from '../components/Toast'
import { NoteCard } from './NotesView'
import { langLabel } from '../lib/lang'
import type { Chat } from '../lib/types'

export function ChatView({ chatId }: { chatId: string }) {
  const chat = useLiveQuery(() => db.chats.get(chatId), [chatId])
  const character = useLiveQuery(() => (chat ? db.characters.get(chat.characterId) : undefined), [chat?.characterId])
  const messages = useLiveQuery(() => chatMessages(chatId), [chatId]) ?? []
  const notes =
    useLiveQuery(async () => (await db.notes.where('chatId').equals(chatId).toArray()).filter((n) => !n.deleted).sort((a, b) => b.updatedAt - a.updatedAt), [chatId]) ?? []
  const stream = useStream(chatId)
  const settings = useSettings()
  const [input, setInput] = useState('')
  const [menu, setMenu] = useState(false)
  const [panel, setPanel] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, stream?.text, chatId])

  useEffect(() => {
    setInput(localStorage.getItem('luna-chat:draft:' + chatId) ?? '')
    setMenu(false)
  }, [chatId])

  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 200) + 'px'
    localStorage.setItem('luna-chat:draft:' + chatId, input)
  }, [input, chatId])

  if (chat === undefined) return <div className="empty">กำลังโหลด…</div>
  if (!chat || chat.deleted)
    return (
      <div className="empty">
        ไม่พบแชทนี้ <button className="btn" onClick={() => go('')}>กลับหน้าแรก</button>
      </div>
    )

  const send = () => {
    const text = input.trim()
    if (!text || stream) return
    setInput('')
    sendMessage(chatId, text)
  }

  const autoNote = notes.find((n) => n.kind === 'auto')

  const doSummarize = async (mode: 'auto' | 'manual') => {
    setSummarizing(true)
    try {
      const n = await summarizeChat(chatId, mode)
      toast(n ? (mode === 'manual' ? 'บันทึกสรุปใหม่แล้ว' : 'อัปเดตสรุปแล้ว') : 'ยังไม่มีเนื้อหาให้สรุป')
    } catch (e) {
      toast('สรุปไม่สำเร็จ: ' + (e as Error).message)
    } finally {
      setSummarizing(false)
    }
  }

  const rename = async () => {
    const t = prompt('ตั้งชื่อหัวข้อแชท', chat.title)
    if (t?.trim()) await touch<Chat>('chats', chatId, { title: t.trim(), titleAuto: false })
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')

  return (
    <div className={'chat-layout' + (panel ? ' panel-open' : '')}>
      <section className="chat">
        <header className="chat-head" style={{ ['--accent' as string]: character?.color }}>
          <button className="icon-btn mobile-only" onClick={() => go('')} aria-label="กลับ">
            ←
          </button>
          <Avatar character={character} size={40} ring />
          <div className="chat-head-text" onClick={rename} title="กดเพื่อเปลี่ยนชื่อ">
            <strong className="ellipsis">{chat.title}</strong>
            <small className="muted ellipsis">
              {character?.name ?? '—'} · {character?.tagline}
            </small>
          </div>
          <button className={'icon-btn' + (panel ? ' on' : '')} onClick={() => setPanel(!panel)} title="บันทึกสรุปของแชทนี้">
            📝<span className="count">{notes.length || ''}</span>
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="เมนู">
              ⋮
            </button>
            {menu && (
              <div className="menu" onClick={() => setMenu(false)}>
                <button onClick={rename}>✏️ เปลี่ยนชื่อหัวข้อ</button>
                <button onClick={() => touch<Chat>('chats', chatId, { pinned: !chat.pinned })}>{chat.pinned ? '📌 เลิกปักหมุด' : '📌 ปักหมุด'}</button>
                <button onClick={() => touch<Chat>('chats', chatId, { archived: !chat.archived })}>{chat.archived ? '📤 นำออกจากที่เก็บ' : '🗄️ เก็บถาวร'}</button>
                <button onClick={() => doSummarize('manual')}>🧾 สรุปเป็นบันทึกใหม่</button>
                <button onClick={() => go('notes?chat=' + chatId)}>📚 ดูบันทึกของแชทนี้</button>
                <button
                  className="danger"
                  onClick={async () => {
                    if (confirm('ลบแชทนี้และบันทึกที่เกี่ยวข้อง?')) {
                      await deleteChat(chatId)
                      go('')
                    }
                  }}
                >
                  🗑️ ลบแชท
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="messages">
          <div className="chat-intro">
            <Avatar character={character} size={64} />
            <p>
              แชทนี้คุยกับ <strong>{character?.name}</strong> โดยเฉพาะ — เนื้อหาไม่ปนกับแชทอื่น
              <br />
              <small className="muted">เริ่มเมื่อ {fmtDateTime(chat.createdAt)}</small>
            </p>
          </div>
          {messages.map((m) => (
            <div key={m.id} className={'msg ' + m.role + (m.error ? ' error' : '')}>
              {m.role === 'assistant' && <Avatar character={character} size={32} />}
              <div className="bubble">
                {m.role === 'assistant' ? <Markdown text={m.content} /> : <div className="plain">{m.content}</div>}
                <div className="msg-meta">
                  <small>{fmtTime(m.createdAt)}</small>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(m.content)
                      toast('คัดลอกแล้ว')
                    }}
                  >
                    คัดลอก
                  </button>
                  {m.id === lastAssistant?.id && !stream && messages.length > 1 && <button onClick={() => regenerate(chatId)}>ตอบใหม่</button>}
                  <button onClick={() => confirm('ลบข้อความนี้?') && softDelete('messages', m.id)}>ลบ</button>
                </div>
              </div>
            </div>
          ))}
          {stream && (
            <div className="msg assistant">
              <Avatar character={character} size={32} />
              <div className="bubble">
                {stream.text ? <Markdown text={stream.text} /> : <div className="typing"><span /><span /><span /></div>}
              </div>
            </div>
          )}
          {autoNote && !stream && (
            <button className="saved-hint" onClick={() => setPanel(true)}>
              ✓ บันทึกสรุปอัตโนมัติแล้ว ({autoNote.messageCount} ข้อความ) · ดูสรุป
            </button>
          )}
          <div ref={endRef} />
        </div>

        <footer className="composer">
          {isMock(settings) && (
            <div className="demo-hint">
              โหมดสาธิต — <a href="#/settings">ตั้งค่า AI</a> เพื่อคุยกับ AI จริง
            </div>
          )}
          <div className="composer-row">
            <textarea
              ref={taRef}
              rows={1}
              value={input}
              placeholder={`พิมพ์ข้อความถึง${character?.name ?? ''}…`}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && settings.enterToSend && !e.nativeEvent.isComposing && window.innerWidth > 700) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            {stream ? (
              <button className="btn send stop" onClick={() => stopStream(chatId)} aria-label="หยุด">
                ■
              </button>
            ) : (
              <button className="btn send" onClick={send} disabled={!input.trim()} aria-label="ส่ง" style={{ background: character?.color }}>
                ➤
              </button>
            )}
          </div>
        </footer>
      </section>

      {panel && (
        <aside className="note-panel">
          <div className="row between">
            <h3>📝 บันทึกสรุปของแชทนี้</h3>
            <button className="icon-btn" onClick={() => setPanel(false)}>
              ✕
            </button>
          </div>
          <div className="row gap">
            <button className="btn small" disabled={summarizing} onClick={() => doSummarize('auto')}>
              {summarizing ? 'กำลังสรุป…' : '↻ อัปเดตสรุป'}
            </button>
            <button className="btn small" disabled={summarizing} onClick={() => doSummarize('manual')}>
              ＋ บันทึกแยก
            </button>
          </div>
          {!notes.length && <p className="muted">ระบบจะสรุปและบันทึกให้อัตโนมัติหลังตอบแต่ละครั้ง</p>}
          {notes.map((n) => (
            <NoteCard key={n.id} note={n} character={character} compact />
          ))}
          {autoNote && autoNote.languages.length > 0 && (
            <p className="muted small">ภาษาที่พบ: {autoNote.languages.map(langLabel).join(', ')}</p>
          )}
        </aside>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now, uid, softDelete } from '../lib/db'
import { useCharacters } from '../lib/hooks'
import { Avatar } from '../components/Avatar'
import { go } from '../lib/router'
import { createChat } from '../lib/actions'
import { DEFAULT_CHARACTERS } from '../lib/seed'
import { complete } from '../lib/llm'
import { isMock } from '../lib/settings'
import { toast } from '../components/Toast'
import type { Character } from '../lib/types'

export function CharactersView() {
  const characters = useCharacters()
  const counts = useLiveQuery(async () => {
    const m = new Map<string, number>()
    ;(await db.chats.toArray()).filter((c) => !c.deleted).forEach((c) => m.set(c.characterId, (m.get(c.characterId) ?? 0) + 1))
    return m
  }) ?? new Map()
  return (
    <div className="page">
      <header className="page-head">
        <button className="icon-btn mobile-only" onClick={() => go('')}>
          ←
        </button>
        <h2>🎭 ตัวละคร</h2>
        <button className="btn primary" onClick={() => go('characters/new')}>
          ＋ สร้างตัวละคร
        </button>
      </header>
      <div className="char-grid">
        {characters.map((c) => (
          <article key={c.id} className="char-card" style={{ ['--accent' as string]: c.color }}>
            <div className="char-banner" />
            <Avatar character={c} size={84} ring />
            <h3>
              {c.name} <small className="muted">{c.nameEn}</small>
            </h3>
            <p className="muted">{c.tagline}</p>
            <small className="muted">
              {c.isDefault ? 'ตัวละครเริ่มต้น' : 'สร้างเอง'} · {counts.get(c.id) ?? 0} แชท
            </small>
            <div className="row gap center">
              <button className="btn primary" style={{ background: c.color }} onClick={() => createChat(c)}>
                💬 คุยเลย
              </button>
              <button className="btn" onClick={() => go('characters/' + c.id)}>
                ✏️ แก้ไข
              </button>
            </div>
          </article>
        ))}
      </div>
      <p className="muted small">
        💡 เปลี่ยนรูปตัวละครได้ในหน้าแก้ไข หรือวางไฟล์รูปไว้ที่ <code>public/characters/&lt;id&gt;.png</code> (เช่น loon.png, luna.png, double.png, creator.png)
      </p>
    </div>
  )
}

const COLORS = ['#3b5bdb', '#9c36b5', '#495057', '#e8590c', '#2f9e44', '#c2255c', '#1098ad', '#f08c00']
const EMOJIS = ['🌙', '💜', '🦉', '✨', '🐱', '🦊', '🌸', '🧑‍🏫', '🧙', '🤖', '📚', '🎨', '💼', '🩺', '🍳', '🌏']

function blank(): Character {
  const t = now()
  return { id: uid(), name: '', nameEn: '', emoji: '🐱', color: COLORS[4], tagline: '', description: '', systemPrompt: '', greeting: '', createdAt: t, updatedAt: t, order: 50 }
}

async function resizeImage(file: File, size = 256): Promise<string> {
  const url = URL.createObjectURL(file)
  const img = new Image()
  await new Promise((res, rej) => {
    img.onload = res
    img.onerror = rej
    img.src = url
  })
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  const s = Math.min(img.width, img.height)
  ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size)
  URL.revokeObjectURL(url)
  return c.toDataURL('image/webp', 0.85)
}

function templatePersona(name: string, desc: string) {
  return {
    tagline: desc.slice(0, 50),
    systemPrompt: `คุณคือ "${name}" ${desc}
บทบาท:
- ตอบสนองตามบุคลิกและความเชี่ยวชาญข้างต้นอย่างสม่ำเสมอ
- ใช้ภาษาที่เข้ากับบุคลิก สุภาพ และเข้าใจง่าย
- ถ้าข้อมูลไม่พอ ให้ถามกลับสั้น ๆ ก่อนตอบ
- ปิดท้ายด้วยข้อเสนอแนะหรือคำถามที่ช่วยให้บทสนทนาเดินต่อ`,
    greeting: `สวัสดี! ${name}เอง ${desc.slice(0, 40)} มีอะไรให้ช่วยบอกได้เลยนะ`,
  }
}

export function CharacterEditor({ id }: { id: string }) {
  const existing = useLiveQuery(async (): Promise<Character | null> => (id === 'new' ? null : ((await db.characters.get(id)) ?? null)), [id])
  const [c, setC] = useState<Character | null>(null)
  const [idea, setIdea] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (existing === undefined) return
    setC(existing ? { ...existing } : blank())
  }, [existing])

  if (!c) return <div className="empty">กำลังโหลด…</div>
  const set = (p: Partial<Character>) => setC({ ...c, ...p })
  const def = DEFAULT_CHARACTERS.find((d) => d.id === c.id)

  const generate = async () => {
    const desc = idea.trim() || c.description
    if (!c.name.trim() || !desc) return toast('กรอกชื่อและคำอธิบายแนวตัวละครก่อน')
    setBusy(true)
    try {
      if (isMock()) {
        set({ ...templatePersona(c.name, desc), description: desc })
      } else {
        const out = await complete(
          [
            {
              role: 'system',
              content:
                'คุณคือผู้ช่วยออกแบบตัวละครสำหรับแชทบอท สร้างบุคลิกเป็นภาษาไทย ตอบเป็น JSON เท่านั้น: {"tagline":"คำโปรยสั้น ไม่เกิน 50 ตัวอักษร","systemPrompt":"system prompt ละเอียด ระบุตัวตน น้ำเสียง สรรพนาม บทบาท วิธีตอบ และข้อควรระวัง เป็นข้อ ๆ","greeting":"คำทักทายแรกตามบุคลิก","emoji":"อีโมจิ 1 ตัว"}',
            },
            { role: 'user', content: `ชื่อตัวละคร: ${c.name}\nแนวตัวละคร: ${desc}` },
          ],
          { json: true },
        )
        const j = JSON.parse(out.match(/\{[\s\S]*\}/)?.[0] ?? '{}')
        set({ tagline: j.tagline ?? c.tagline, systemPrompt: j.systemPrompt ?? c.systemPrompt, greeting: j.greeting ?? c.greeting, emoji: j.emoji ?? c.emoji, description: desc })
      }
      toast('สร้างบุคลิกแล้ว ตรวจทานและแก้ไขได้ก่อนบันทึก')
    } catch (e) {
      toast('สร้างไม่สำเร็จ: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!c.name.trim()) return toast('กรุณาใส่ชื่อตัวละคร')
    if (!c.systemPrompt.trim()) return toast('กรุณาใส่บุคลิก (system prompt) หรือกด “สร้างบุคลิกจากคำอธิบาย”')
    await db.characters.put({ ...c, name: c.name.trim(), updatedAt: now() })
    toast('บันทึกตัวละครแล้ว')
    go('characters')
  }

  return (
    <div className="page narrow">
      <header className="page-head">
        <button className="icon-btn" onClick={() => go('characters')}>
          ←
        </button>
        <h2>{id === 'new' ? 'สร้างตัวละครใหม่' : `แก้ไข ${c.name}`}</h2>
      </header>

      <div className="card editor-top">
        <Avatar character={c} size={96} ring />
        <div className="grow">
          <label>รูปตัวละคร</label>
          <div className="row gap wrap">
            <label className="btn small">
              อัปโหลดรูป
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (f) set({ avatar: await resizeImage(f) })
                }}
              />
            </label>
            {c.avatar && (
              <button className="btn small" onClick={() => set({ avatar: def?.avatar && c.avatar !== def.avatar ? def.avatar : undefined })}>
                {def?.avatar && c.avatar !== def.avatar ? 'ใช้รูปเริ่มต้น' : 'ใช้อีโมจิแทน'}
              </button>
            )}
          </div>
          <label>อีโมจิ / สี</label>
          <div className="chips">
            {EMOJIS.map((e) => (
              <button key={e} className={'chip emoji' + (c.emoji === e ? ' on' : '')} onClick={() => set({ emoji: e })}>
                {e}
              </button>
            ))}
          </div>
          <div className="chips">
            {COLORS.map((col) => (
              <button key={col} className={'swatch' + (c.color === col ? ' on' : '')} style={{ background: col }} onClick={() => set({ color: col })} aria-label={col} />
            ))}
            <input type="color" value={c.color} onChange={(e) => set({ color: e.target.value })} />
          </div>
        </div>
      </div>

      <div className="card form">
        <div className="row gap wrap">
          <div className="grow">
            <label>ชื่อตัวละคร *</label>
            <input value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder="เช่น ครูมิว" />
          </div>
          <div className="grow">
            <label>ชื่อภาษาอังกฤษ</label>
            <input value={c.nameEn} onChange={(e) => set({ nameEn: e.target.value })} placeholder="เช่น Teacher Mew" />
          </div>
        </div>

        <label>แนวตัวละคร (อธิบายสั้น ๆ)</label>
        <textarea
          rows={3}
          value={idea || c.description}
          onChange={(e) => {
            setIdea(e.target.value)
            set({ description: e.target.value })
          }}
          placeholder="เช่น ครูสอนภาษาจีนใจดี อธิบายพินอินและวรรณยุกต์ละเอียด ชอบยกตัวอย่างประโยคในชีวิตประจำวัน"
        />
        <button className="btn accent" onClick={generate} disabled={busy}>
          {busy ? 'กำลังสร้าง…' : '🪄 สร้างบุคลิกจากคำอธิบาย'}
        </button>

        <label>คำโปรย</label>
        <input value={c.tagline} onChange={(e) => set({ tagline: e.target.value })} />

        <label>บุคลิกและวิธีตอบ (System prompt) *</label>
        <textarea rows={10} value={c.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} />

        <label>คำทักทายแรก</label>
        <textarea rows={2} value={c.greeting} onChange={(e) => set({ greeting: e.target.value })} />

        <div className="row gap wrap modal-actions">
          <button className="btn primary" onClick={save}>
            💾 บันทึก
          </button>
          {def && (
            <button className="btn" onClick={() => setC({ ...c, ...def, updatedAt: now() })}>
              ↺ คืนค่าเริ่มต้น
            </button>
          )}
          {id !== 'new' && (
            <button
              className="btn danger"
              onClick={async () => {
                if (confirm(`ลบตัวละคร ${c.name}? (แชทเดิมยังอยู่)`)) {
                  await softDelete('characters', c.id)
                  go('characters')
                }
              }}
            >
              ลบตัวละคร
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

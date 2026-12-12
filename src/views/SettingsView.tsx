import { useState } from 'react'
import { PROVIDERS, updateSettings, useSettings, syncConfigured } from '../lib/settings'
import { testConnection } from '../lib/llm'
import { syncNow, useSyncStatus, resetSyncState, refreshSyncStatus, GIST_DESCRIPTION } from '../lib/sync'
import { exportBackup, importBackup, downloadBlob, exportNotesMarkdown } from '../lib/backup'
import { toast } from '../components/Toast'
import { go } from '../lib/router'
import { db } from '../lib/db'
import { useInstallPrompt, promptInstall, isStandalone } from '../lib/install'
import { fmtDateTime } from '../lib/format'

function randomPassphrase() {
  const words = ['moon', 'luna', 'star', 'owl', 'night', 'lotus', 'river', 'cloud', 'mango', 'tiger', 'jasmine', 'comet', 'ember', 'pearl', 'breeze', 'orbit']
  const r = crypto.getRandomValues(new Uint32Array(5))
  return Array.from(r, (x) => words[x % words.length]).join('-') + '-' + (r[0] % 1000)
}

export function SettingsView() {
  const s = useSettings()
  const sync = useSyncStatus()
  const install = useInstallPrompt()
  const [testing, setTesting] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const preset = PROVIDERS.find((p) => p.id === s.provider)

  return (
    <div className="page narrow">
      <header className="page-head">
        <button className="icon-btn mobile-only" onClick={() => go('')}>
          ←
        </button>
        <h2>⚙️ ตั้งค่า</h2>
      </header>

      <section className="card form">
        <h3>🤖 ผู้ให้บริการ AI</h3>
        <label>เลือกผู้ให้บริการ</label>
        <select
          value={s.provider}
          onChange={(e) => {
            const p = PROVIDERS.find((x) => x.id === e.target.value)!
            updateSettings({ provider: p.id, baseUrl: p.baseUrl || (p.id === 'custom' ? s.baseUrl : ''), model: p.model || s.model })
          }}
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {preset?.note && <p className="muted small">{preset.note}</p>}
        {s.provider === 'luna' && (
          <p className="muted small">
            ใช้ได้ทันทีทุกอุปกรณ์ · ไม่ต้องสมัครหรือใส่คีย์ · ข้อความถูกส่งไปประมวลผลที่ Cloudflare Workers AI ·{' '}
            <button className="link-btn" onClick={() => updateSettings({ provider: 'custom', baseUrl: '', model: '' })}>
              ใช้ผู้ให้บริการอื่นแทน
            </button>
          </p>
        )}
        {s.provider !== 'luna' && (
          <>
            <label>Base URL (OpenAI-compatible)</label>
            <input value={s.baseUrl} onChange={(e) => updateSettings({ baseUrl: e.target.value })} placeholder="https://…/v1" />
            <label>API Key {preset?.needsKey ? '*' : '(ถ้ามี)'}</label>
            <div className="row gap">
              <input className="grow" type={showKey ? 'text' : 'password'} value={s.apiKey} onChange={(e) => updateSettings({ apiKey: e.target.value })} placeholder="sk-…" autoComplete="off" />
              <button className="btn small" onClick={() => setShowKey(!showKey)}>
                {showKey ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            <p className="muted small">🔒 API Key เก็บไว้ในเครื่องนี้เท่านั้น ไม่ถูกซิงค์และไม่ถูกส่งไปที่อื่นนอกจากผู้ให้บริการ AI</p>
            <div className="row gap wrap">
              <div className="grow">
                <label>โมเดลสำหรับแชท</label>
                <input value={s.model} onChange={(e) => updateSettings({ model: e.target.value })} />
              </div>
              <div className="grow">
                <label>โมเดลสำหรับสรุป (เว้นว่าง = ใช้ตัวเดียวกัน)</label>
                <input value={s.summaryModel} onChange={(e) => updateSettings({ summaryModel: e.target.value })} />
              </div>
            </div>
          </>
        )}
        <div className="row gap wrap">
          <div className="grow">
            <label>ความสร้างสรรค์ (temperature): {s.temperature.toFixed(1)}</label>
            <input type="range" min={0} max={1.5} step={0.1} value={s.temperature} onChange={(e) => updateSettings({ temperature: +e.target.value })} />
          </div>
          <div className="grow">
            <label>จำนวนข้อความล่าสุดที่ส่งเป็นบริบท: {s.contextMessages}</label>
            <input type="range" min={6} max={80} step={2} value={s.contextMessages} onChange={(e) => updateSettings({ contextMessages: +e.target.value })} />
          </div>
        </div>
        <button
          className="btn"
          disabled={testing}
          onClick={async () => {
            setTesting(true)
            try {
              toast('✓ ' + (await testConnection()))
            } catch (e) {
              toast('✗ ' + (e as Error).message)
            } finally {
              setTesting(false)
            }
          }}
        >
          {testing ? 'กำลังทดสอบ…' : 'ทดสอบการเชื่อมต่อ'}
        </button>
      </section>

      <section className="card form">
        <h3>💬 การสนทนาและบันทึก</h3>
        <Toggle label="สรุปและบันทึกอัตโนมัติหลังตอบทุกครั้ง" checked={s.autoSummary} onChange={(v) => updateSettings({ autoSummary: v })} />
        <Toggle label="แสดงคำอ่าน (พินอิน/โรมาจิ/คำอ่านไทย) และคำแปลไทยเมื่อมีภาษาต่างประเทศ" checked={s.readingAids} onChange={(v) => updateSettings({ readingAids: v })} />
        <Toggle label="กด Enter เพื่อส่ง (Shift+Enter ขึ้นบรรทัดใหม่ · บนมือถือใช้ปุ่มส่ง)" checked={s.enterToSend} onChange={(v) => updateSettings({ enterToSend: v })} />
      </section>

      <section className="card form">
        <h3>🎨 หน้าตา</h3>
        <label>ธีม</label>
        <div className="chips">
          {(
            [
              ['system', 'ตามระบบ'],
              ['light', '☀️ สว่าง'],
              ['dark', '🌙 มืด'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className={'chip' + (s.theme === v ? ' on' : '')} onClick={() => updateSettings({ theme: v })}>
              {l}
            </button>
          ))}
        </div>
        <label>ขนาดตัวอักษร: {Math.round(s.fontScale * 100)}%</label>
        <input type="range" min={0.85} max={1.3} step={0.05} value={s.fontScale} onChange={(e) => updateSettings({ fontScale: +e.target.value })} />
      </section>

      <section className="card form">
        <h3>🔄 ซิงค์ข้ามอุปกรณ์</h3>
        <p className="muted small">
          ใช้ “รหัสซิงค์” ชุดเดียวกันทุกอุปกรณ์ ข้อมูลถูกเข้ารหัสในเครื่องก่อนส่ง (ปลายทางอ่านเนื้อหาไม่ได้) · token, API Key และการตั้งค่าไม่ถูกซิงค์
        </p>
        <label>วิธีซิงค์</label>
        <div className="chips">
          <button className={'chip' + (s.syncMode === 'gist' ? ' on' : '')} onClick={() => { updateSettings({ syncMode: 'gist' }); refreshSyncStatus() }}>
            ⭐ GitHub Gist (แนะนำ)
          </button>
          <button className={'chip' + (s.syncMode === 'server' ? ' on' : '')} onClick={() => { updateSettings({ syncMode: 'server' }); refreshSyncStatus() }}>
            🛠️ เซิร์ฟเวอร์ของตัวเอง (ขั้นสูง)
          </button>
        </div>
        {s.syncMode === 'gist' ? (
          <>
            <label>GitHub token (สิทธิ์ Gist อย่างเดียว)</label>
            <div className="row gap">
              <input
                className="grow"
                type={showToken ? 'text' : 'password'}
                value={s.gistToken}
                onChange={(e) => updateSettings({ gistToken: e.target.value.trim() })}
                onBlur={refreshSyncStatus}
                placeholder="github_pat_… หรือ ghp_…"
                autoComplete="off"
              />
              <button className="btn small" onClick={() => setShowToken(!showToken)}>
                {showToken ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            <p className="muted small">
              สร้าง token ที่{' '}
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
                GitHub → Fine-grained token
              </a>{' '}
              (Account permissions → Gists: Read and write) หรือ{' '}
              <a href="https://github.com/settings/tokens/new?scopes=gist&description=Luna%20Chat%20sync" target="_blank" rel="noreferrer">
                Classic token (ติ๊ก gist)
              </a>{' '}
              · ใส่ครั้งเดียวต่ออุปกรณ์ · ข้อมูลเก็บใน secret gist ชื่อ “{GIST_DESCRIPTION}”
            </p>
          </>
        ) : (
          <>
            <label>Sync server URL</label>
            <input value={s.syncUrl} onChange={(e) => updateSettings({ syncUrl: e.target.value.trim() })} placeholder="เช่น http://192.168.1.10:8787 หรือ https://luna-sync.xxx.workers.dev" onBlur={refreshSyncStatus} />
          </>
        )}
        <label>รหัสซิงค์ (จำไว้ — ใช้ชุดเดียวกันทุกเครื่อง)</label>
        <div className="row gap">
          <input className="grow" value={s.syncPassphrase} onChange={(e) => updateSettings({ syncPassphrase: e.target.value })} onBlur={refreshSyncStatus} placeholder="อย่างน้อย 12 ตัวอักษร" />
          <button className="btn small" onClick={() => { updateSettings({ syncPassphrase: randomPassphrase() }); refreshSyncStatus() }}>
            สุ่ม
          </button>
        </div>
        <Toggle label="ซิงค์อัตโนมัติ" checked={s.autoSync} onChange={(v) => updateSettings({ autoSync: v })} />
        <div className="row gap wrap">
          <button
            className="btn primary"
            disabled={!syncConfigured(s) || sync.state === 'syncing'}
            onClick={async () => {
              refreshSyncStatus()
              await syncNow()
            }}
          >
            {sync.state === 'syncing' ? 'กำลังซิงค์…' : 'ซิงค์ตอนนี้'}
          </button>
          <button
            className="btn small"
            onClick={() => {
              resetSyncState()
              toast('รีเซ็ตสถานะซิงค์แล้ว ครั้งถัดไปจะตรวจข้อมูลทั้งหมดใหม่')
            }}
          >
            ซิงค์ใหม่ทั้งหมด
          </button>
        </div>
        <p className={'small ' + (sync.state === 'error' ? 'err-text' : 'muted')}>
          สถานะ: {sync.state === 'off' ? 'ยังไม่เปิดใช้ (กรอกข้อมูลให้ครบ รหัสซิงค์อย่างน้อย 8 ตัว)' : sync.state === 'syncing' ? 'กำลังซิงค์' : sync.state === 'error' ? 'ผิดพลาด — ' + sync.error : 'พร้อม'}
          {sync.lastSync ? ` · ล่าสุด ${fmtDateTime(sync.lastSync)} (ส่ง ${sync.pushed ?? 0} / รับ ${sync.pulled ?? 0})` : ''}
        </p>
      </section>

      <section className="card form">
        <h3>💾 สำรองข้อมูล</h3>
        <div className="row gap wrap">
          <button className="btn" onClick={async () => downloadBlob(await exportBackup(), `luna-chat-backup-${new Date().toISOString().slice(0, 10)}.json`)}>
            ⬇️ ส่งออก (JSON)
          </button>
          <label className="btn">
            ⬆️ นำเข้า (JSON)
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  toast(`นำเข้าแล้ว ${await importBackup(f)} รายการ`)
                } catch (err) {
                  toast('นำเข้าไม่สำเร็จ: ' + (err as Error).message)
                }
                e.target.value = ''
              }}
            />
          </label>
          <button className="btn" onClick={async () => downloadBlob(await exportNotesMarkdown(), 'luna-chat-notes.md')}>
            📄 ส่งออกบันทึก (Markdown)
          </button>
        </div>
      </section>

      <section className="card form">
        <h3>📱 แอป</h3>
        {isStandalone() ? (
          <p className="muted">ติดตั้งเป็นแอปแล้ว ✓</p>
        ) : install ? (
          <button className="btn primary" onClick={promptInstall}>
            ติดตั้งเป็นแอปบนอุปกรณ์นี้
          </button>
        ) : (
          <p className="muted small">ติดตั้งเป็นแอปได้จากเมนูเบราว์เซอร์: iPhone/iPad (Safari) → แชร์ → “เพิ่มไปยังหน้าจอโฮม” · Android/PC (Chrome/Edge) → ไอคอนติดตั้งที่แถบที่อยู่</p>
        )}
        <button
          className="btn small"
          onClick={async () => {
            const ok = await navigator.storage?.persist?.()
            toast(ok ? 'ขอพื้นที่จัดเก็บถาวรสำเร็จ' : 'เบราว์เซอร์ไม่อนุญาต (ข้อมูลยังเก็บอยู่ตามปกติ)')
          }}
        >
          ขอให้เบราว์เซอร์เก็บข้อมูลถาวร
        </button>
      </section>

      <section className="card form">
        <h3 className="err-text">⚠️ โซนอันตราย</h3>
        <button
          className="btn danger"
          onClick={async () => {
            if (!confirm('ลบข้อมูลทั้งหมดในเครื่องนี้? (ข้อมูลบนเซิร์ฟเวอร์ซิงค์ไม่ถูกลบ)')) return
            await db.delete()
            resetSyncState()
            location.hash = ''
            location.reload()
          }}
        >
          ลบข้อมูลทั้งหมดในเครื่องนี้
        </button>
      </section>
      <p className="muted small center">Luna Chat v0.1 · ข้อมูลเก็บในเครื่อง (IndexedDB) · ใช้งานออฟไลน์ได้</p>
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
      <span>{label}</span>
    </label>
  )
}

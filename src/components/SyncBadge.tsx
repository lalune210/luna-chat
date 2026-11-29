import { useEffect, useState } from 'react'
import { useSyncStatus, syncNow } from '../lib/sync'
import { go } from '../lib/router'

export function SyncBadge() {
  const st = useSyncStatus()
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (!online) return <span className="badge warn" title="ออฟไลน์ — ยังดูข้อมูลที่บันทึกไว้ได้">ออฟไลน์</span>
  if (st.state === 'off')
    return (
      <button className="badge" title="ยังไม่ได้ตั้งค่าซิงค์" onClick={() => go('settings')}>
        เฉพาะเครื่องนี้
      </button>
    )
  const label = st.state === 'syncing' ? 'กำลังซิงค์…' : st.state === 'error' ? 'ซิงค์ผิดพลาด' : 'ซิงค์แล้ว'
  return (
    <button className={'badge ' + (st.state === 'error' ? 'err' : 'ok')} title={st.error ?? 'กดเพื่อซิงค์ตอนนี้'} onClick={() => syncNow()}>
      {st.state === 'syncing' ? '⟳' : st.state === 'error' ? '⚠' : '✓'} {label}
    </button>
  )
}

export function fmtTime(ts: number) {
  const d = new Date(ts)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  if (sameDay) return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  const y = new Date(today)
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'เมื่อวาน'
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : '2-digit' })
}

export function fmtDateTime(ts: number) {
  return new Date(ts).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
}

export function dayGroup(ts: number): string {
  const d = new Date(ts)
  const t = new Date()
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.floor((start(t) - start(d)) / 86400000)
  if (diff <= 0) return 'วันนี้'
  if (diff === 1) return 'เมื่อวาน'
  if (diff < 7) return '7 วันที่ผ่านมา'
  if (diff < 30) return '30 วันที่ผ่านมา'
  return d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
}

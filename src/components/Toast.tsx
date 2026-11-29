import { useSyncExternalStore } from 'react'

let msgs: { id: number; text: string }[] = []
const ls = new Set<() => void>()
export function toast(text: string) {
  const id = Date.now() + Math.random()
  msgs = [...msgs, { id, text }]
  ls.forEach((l) => l())
  setTimeout(() => {
    msgs = msgs.filter((m) => m.id !== id)
    ls.forEach((l) => l())
  }, 2600)
}
export function Toasts() {
  const list = useSyncExternalStore(
    (cb) => {
      ls.add(cb)
      return () => ls.delete(cb)
    },
    () => msgs,
  )
  return (
    <div className="toasts">
      {list.map((m) => (
        <div key={m.id} className="toast">
          {m.text}
        </div>
      ))}
    </div>
  )
}

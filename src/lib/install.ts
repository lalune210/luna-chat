import { useSyncExternalStore } from 'react'

interface BIPEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}
let deferred: BIPEvent | null = null
const ls = new Set<() => void>()
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e as BIPEvent
  ls.forEach((l) => l())
})
window.addEventListener('appinstalled', () => {
  deferred = null
  ls.forEach((l) => l())
})
export function useInstallPrompt() {
  return useSyncExternalStore(
    (cb) => {
      ls.add(cb)
      return () => ls.delete(cb)
    },
    () => deferred,
  )
}
export async function promptInstall() {
  if (!deferred) return
  await deferred.prompt()
  deferred = null
  ls.forEach((l) => l())
}
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches

import { useSyncExternalStore } from 'react'

export interface ProviderPreset {
  id: string
  label: string
  baseUrl: string
  model: string
  needsKey: boolean
  note?: string
}

export const PROVIDERS: ProviderPreset[] = [
  { id: 'mock', label: 'โหมดสาธิต (ไม่ใช้ AI จริง)', baseUrl: '', model: 'demo', needsKey: false, note: 'ตอบด้วยข้อความตัวอย่าง ใช้ทดลองหน้าตาแอปได้ทันที' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter (หลายโมเดล)', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', needsKey: true },
  { id: 'xai', label: 'xAI (Grok)', baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini', needsKey: true },
  { id: 'gemini', label: 'Google Gemini (OpenAI-compatible)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash', needsKey: true },
  { id: 'ollama', label: 'Ollama (ในเครื่อง/ออฟไลน์)', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', needsKey: false, note: 'ต้องตั้ง OLLAMA_ORIGINS=* เพื่ออนุญาตให้เบราว์เซอร์เรียกได้' },
  { id: 'lmstudio', label: 'LM Studio (ในเครื่อง/ออฟไลน์)', baseUrl: 'http://localhost:1234/v1', model: 'local-model', needsKey: false, note: 'เปิด Local Server และเปิด CORS ใน LM Studio' },
  { id: 'custom', label: 'กำหนดเอง (OpenAI-compatible)', baseUrl: '', model: '', needsKey: false },
]

export interface Settings {
  provider: string
  baseUrl: string
  apiKey: string
  model: string
  summaryModel: string
  temperature: number
  contextMessages: number
  autoSummary: boolean
  readingAids: boolean
  theme: 'system' | 'light' | 'dark'
  fontScale: number
  enterToSend: boolean
  /** gist = เก็บใน GitHub Gist ส่วนตัว (แนะนำ) · server = เซิร์ฟเวอร์ของตัวเอง (ขั้นสูง) */
  syncMode: 'gist' | 'server'
  /** GitHub token (สิทธิ์ gist เท่านั้น) เก็บในเครื่องนี้เท่านั้น */
  gistToken: string
  syncUrl: string
  syncPassphrase: string
  autoSync: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'mock',
  baseUrl: '',
  apiKey: '',
  model: 'demo',
  summaryModel: '',
  temperature: 0.7,
  contextMessages: 30,
  autoSummary: true,
  readingAids: true,
  theme: 'system',
  fontScale: 1,
  enterToSend: true,
  syncMode: 'gist',
  gistToken: '',
  syncUrl: '',
  syncPassphrase: '',
  autoSync: true,
}

const KEY = 'luna-chat:settings'
let current: Settings = load()
const listeners = new Set<() => void>()

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      // ผู้ใช้เดิมที่ตั้งเซิร์ฟเวอร์ไว้แล้ว ให้ใช้โหมดเซิร์ฟเวอร์ต่อ
      if (!saved.syncMode && saved.syncUrl) saved.syncMode = 'server'
      return { ...DEFAULT_SETTINGS, ...saved }
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS }
}

export function getSettings(): Settings {
  return current
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  listeners.forEach((l) => l())
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
  )
}

export function isMock(s: Settings = current) {
  return s.provider === 'mock' || !s.baseUrl
}

export function syncConfigured(s: Settings = current) {
  if (s.syncPassphrase.length < 8) return false
  return s.syncMode === 'gist' ? !!s.gistToken.trim() : !!s.syncUrl.trim()
}

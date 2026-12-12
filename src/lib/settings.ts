import { useSyncExternalStore } from 'react'

/** Worker ของ Luna Chat บน Cloudflare (OpenAI-compatible) */
export const LUNA_AI_URL = 'https://luna-chat-ai.clipboard-k7m2.workers.dev/v1'

export interface ProviderPreset {
  id: string
  label: string
  baseUrl: string
  model: string
  needsKey: boolean
  note?: string
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'luna',
    label: '⚡ Luna AI ฟรี (พร้อมใช้งานทันที)',
    baseUrl: LUNA_AI_URL,
    model: 'luna-auto',
    needsKey: false,
    note: 'AI จริงฟรี ใช้ได้ทันทีไม่ต้องใส่ API key (Cloudflare Workers AI) · โมเดลถูกเลือกให้อัตโนมัติ · มีโควตาฟรีต่อวัน รีเซ็ต 07:00 น. เวลาไทย',
  },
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
  provider: 'luna',
  baseUrl: LUNA_AI_URL,
  apiKey: '',
  model: 'luna-auto',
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
      // ย้ายจากโหมดสาธิตเดิม หรือยังไม่เคยตั้งค่า → ใช้ Luna AI ฟรี
      if (!saved.provider || saved.provider === 'mock' || saved.provider === 'demo' || (saved.provider !== 'custom' && !saved.baseUrl)) {
        saved.provider = 'luna'
        saved.baseUrl = LUNA_AI_URL
        saved.model = 'luna-auto'
        saved.apiKey = ''
      }
      // ผู้ใช้เดิมที่ตั้งเซิร์ฟเวอร์ไว้แล้ว ให้ใช้โหมดเซิร์ฟเวอร์ต่อ
      if (!saved.syncMode && saved.syncUrl) saved.syncMode = 'server'
      const merged = { ...DEFAULT_SETTINGS, ...saved }
      // ถ้าเลือก Luna AI ให้ใช้ URL ล่าสุดเสมอ
      if (merged.provider === 'luna') merged.baseUrl = LUNA_AI_URL
      try {
        localStorage.setItem(KEY, JSON.stringify(merged))
      } catch {
        /* ignore */
      }
      return merged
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

/** ใช้ Luna AI ในตัว */
export function isLunaAI(s: Settings = current) {
  return s.provider === 'luna'
}

export function syncConfigured(s: Settings = current) {
  if (s.syncPassphrase.length < 8) return false
  return s.syncMode === 'gist' ? !!s.gistToken.trim() : !!s.syncUrl.trim()
}

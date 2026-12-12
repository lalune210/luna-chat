/**
 * Luna Chat AI — Cloudflare Worker + Workers AI
 * ให้บริการ endpoint แบบ OpenAI-compatible: POST /v1/chat/completions (stream ได้) และ GET /health
 * ไม่มี secret ในโค้ด — ใช้เฉพาะ binding `AI`
 */

interface Env {
  AI: {
    run(model: string, input: Record<string, unknown>): Promise<unknown>
  }
  /** ไม่บังคับ: ตั้งเป็น secret ถ้าต้องการให้เรียกจากที่อื่นที่ไม่ใช่เว็บแอปได้ */
  ACCESS_TOKEN?: string
  CHAT_MODEL?: string
  SUMMARY_MODEL?: string
}

const ALLOWED_ORIGINS = new Set([
  'https://lalune210.github.io',
  'http://localhost:5173',
  'http://localhost:8787',
  'http://localhost:4173',
])

/** โมเดลเริ่มต้น — เปลี่ยนผ่าน vars ใน wrangler.toml ได้ */
const DEFAULT_CHAT_MODEL = '@cf/aisingapore/gemma-sea-lion-v4-27b-it'
const DEFAULT_SUMMARY_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast'

const LIMITS = {
  maxMessages: 60,
  maxTotalChars: 60_000,
  maxOneMessageChars: 12_000,
  chatMaxTokens: 1024,
  chatDefaultTokens: 900,
  summaryMaxTokens: 512,
  summaryDefaultTokens: 450,
}

type Msg = { role: 'system' | 'user' | 'assistant'; content: string }

function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { Vary: 'Origin' }
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h['Access-Control-Allow-Origin'] = origin
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
    h['Access-Control-Max-Age'] = '86400'
  }
  return h
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) },
  })
}

function apiError(status: number, message: string, type: string, origin: string | null, code?: string) {
  return json({ error: { message, type, code: code ?? String(status) } }, status, origin)
}

function hasValidToken(req: Request, env: Env) {
  if (!env.ACCESS_TOKEN) return false
  const auth = req.headers.get('Authorization') ?? ''
  return auth === `Bearer ${env.ACCESS_TOKEN}`
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : ''))
      .join('')
  }
  return ''
}

function clampMessages(raw: unknown): Msg[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return 'ต้องส่ง messages เป็นรายการข้อความ'
  const msgs: Msg[] = []
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue
    const role = (m as { role?: string }).role
    if (role !== 'system' && role !== 'user' && role !== 'assistant') continue
    let content = textOf((m as { content?: unknown }).content)
    if (content.length > LIMITS.maxOneMessageChars) content = content.slice(0, LIMITS.maxOneMessageChars)
    msgs.push({ role, content })
  }
  if (!msgs.some((m) => m.role === 'user')) return 'ไม่พบข้อความของผู้ใช้'
  // บางโมเดล (เช่น SEA-LION) ไม่รับบทสนทนาที่ข้อความแรกที่ไม่ใช่ system เป็น assistant (คำทักทายของตัวละคร)
  // → ย้ายคำทักทายไปต่อท้าย system prompt แทน
  const firstConv = msgs.findIndex((m) => m.role !== 'system')
  if (firstConv >= 0 && msgs[firstConv].role === 'assistant') {
    const leading: string[] = []
    while (firstConv < msgs.length && msgs[firstConv].role === 'assistant') leading.push(msgs.splice(firstConv, 1)[0].content)
    const note = `คำทักทายที่คุณพูดกับผู้ใช้ตอนเริ่มแชท: "${leading.join(' ')}"`
    const lastSys = msgs.map((m) => m.role).lastIndexOf('system')
    if (lastSys >= 0) msgs[lastSys] = { role: 'system', content: msgs[lastSys].content + '\n\n' + note }
    else msgs.unshift({ role: 'system', content: note })
  }
  // จำกัดจำนวน: เก็บ system ไว้ + ข้อความล่าสุด
  let kept = msgs
  if (kept.length > LIMITS.maxMessages) {
    const sys = kept.filter((m) => m.role === 'system').slice(0, 2)
    const rest = kept.filter((m) => m.role !== 'system').slice(-(LIMITS.maxMessages - sys.length))
    kept = [...sys, ...rest]
  }
  // จำกัดความยาวรวม: ตัดข้อความเก่าที่ไม่ใช่ system ออก
  let total = kept.reduce((n, m) => n + m.content.length, 0)
  while (total > LIMITS.maxTotalChars) {
    const i = kept.findIndex((m) => m.role !== 'system')
    if (i < 0 || i === kept.length - 1) break
    total -= kept[i].content.length
    kept.splice(i, 1)
  }
  return kept
}

/** ตัดส่วนคิด (reasoning) ของโมเดลตระกูล Qwen3 ออก */
function stripThink(s: string) {
  return s.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s+/, '')
}

function classifyError(e: unknown): { status: number; message: string; type: string; code: string } {
  const msg = e instanceof Error ? e.message : String(e)
  if (/neuron|quota|limit|capacity|429|3040|daily/i.test(msg)) {
    return {
      status: 429,
      type: 'quota_exceeded',
      code: 'quota_exceeded',
      message: 'วันนี้ใช้ AI ฟรีครบโควตาแล้ว (10,000 neurons ต่อวัน) โควตาจะรีเซ็ตเวลา 07:00 น. ตามเวลาไทย ลองใหม่พรุ่งนี้ หรือเปลี่ยนผู้ให้บริการ AI ในหน้าตั้งค่า',
    }
  }
  if (/model|not found|deprecated|No such/i.test(msg)) {
    return { status: 502, type: 'model_error', code: 'model_error', message: 'โมเดล AI ไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง' }
  }
  return { status: 502, type: 'upstream_error', code: 'upstream_error', message: 'AI ตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }
}

const enc = new TextEncoder()

/** แปลงสตรีมของ Workers AI (SSE แบบ {response}) เป็นสตรีมแบบ OpenAI */
function toOpenAIStream(upstream: ReadableStream<Uint8Array>, model: string, id: string) {
  const decoder = new TextDecoder()
  let buf = ''
  let pending = '' // เก็บข้อความช่วงต้นไว้ตรวจ <think>
  let decided = false
  let inThink = false
  const created = Math.floor(Date.now() / 1000)

  const chunk = (delta: Record<string, unknown>, finish: string | null = null) =>
    enc.encode(
      `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
    )

  const emitText = (controller: TransformStreamDefaultController<Uint8Array>, piece: string) => {
    if (!decided) {
      pending += piece
      const t = pending.replace(/^\s+/, '')
      if (t.length < 7 && '<think>'.startsWith(t)) return // ยังไม่แน่ใจ
      if (t.startsWith('<think>')) inThink = true
      decided = true
      piece = pending
      pending = ''
    }
    if (inThink) {
      pending += piece
      const end = pending.indexOf('</think>')
      if (end < 0) return
      piece = pending.slice(end + 8).replace(/^\s+/, '')
      pending = ''
      inThink = false
      if (!piece) return
    }
    controller.enqueue(chunk({ content: piece }))
  }

  return upstream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start(controller) {
        controller.enqueue(chunk({ role: 'assistant', content: '' }))
      },
      transform(value, controller) {
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          const t = line.trim()
          if (!t.startsWith('data:')) continue
          const data = t.slice(5).trim()
          if (!data || data === '[DONE]') continue
          try {
            const j = JSON.parse(data) as { response?: string; choices?: { delta?: { content?: string } }[] }
            const piece = typeof j.response === 'string' ? j.response : (j.choices?.[0]?.delta?.content ?? '')
            if (piece) emitText(controller, piece)
          } catch {
            /* ข้ามบรรทัดที่อ่านไม่ได้ */
          }
        }
      },
      flush(controller) {
        if (pending && !inThink) controller.enqueue(chunk({ content: pending }))
        controller.enqueue(chunk({}, 'stop'))
        controller.enqueue(enc.encode('data: [DONE]\n\n'))
      },
    }),
  )
}

async function handleChat(req: Request, env: Env, origin: string | null) {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return apiError(400, 'รูปแบบคำขอไม่ถูกต้อง (ต้องเป็น JSON)', 'invalid_request_error', origin)
  }
  const msgs = clampMessages(body.messages)
  if (typeof msgs === 'string') return apiError(400, msgs, 'invalid_request_error', origin)

  const isSummary = body.luna_task === 'summary'
  const cap = isSummary ? LIMITS.summaryMaxTokens : LIMITS.chatMaxTokens
  const def = isSummary ? LIMITS.summaryDefaultTokens : LIMITS.chatDefaultTokens
  const asked = Number(body.max_tokens ?? body.max_completion_tokens)
  const max_tokens = Math.min(cap, Number.isFinite(asked) && asked > 0 ? Math.floor(asked) : def)
  const t = Number(body.temperature)
  const temperature = Number.isFinite(t) ? Math.max(0, Math.min(2, t)) : isSummary ? 0.3 : 0.7
  const stream = body.stream === true

  const model = isSummary ? (env.SUMMARY_MODEL ?? DEFAULT_SUMMARY_MODEL) : (env.CHAT_MODEL ?? DEFAULT_CHAT_MODEL)
  const input: Record<string, unknown> = { messages: msgs, max_tokens, temperature, stream }
  const id = 'chatcmpl-' + crypto.randomUUID()

  let result: unknown
  try {
    result = await env.AI.run(model, input)
  } catch (e) {
    const c = classifyError(e)
    return apiError(c.status, c.message, c.type, origin, c.code)
  }

  if (stream) {
    if (!(result instanceof ReadableStream)) return apiError(502, 'AI ไม่ได้ส่งข้อมูลแบบสตรีม', 'upstream_error', origin)
    return new Response(toOpenAIStream(result as ReadableStream<Uint8Array>, model, id), {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...corsHeaders(origin),
      },
    })
  }

  const r = result as { response?: string; choices?: { message?: { content?: string } }[]; usage?: Record<string, number> }
  const content = stripThink(typeof r.response === 'string' ? r.response : (r.choices?.[0]?.message?.content ?? ''))
  if (!content.trim()) return apiError(502, 'AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่อีกครั้ง', 'empty_response', origin)
  return json(
    {
      id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: r.usage ?? undefined,
    },
    200,
    origin,
  )
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const origin = req.headers.get('Origin')
    const path = url.pathname.replace(/\/+$/, '') || '/'

    if (req.method === 'OPTIONS') {
      if (!origin || !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 })
      return new Response(null, { status: 204, headers: corsHeaders(origin) })
    }

    if (req.method === 'GET' && (path === '/health' || path === '/v1/health' || path === '/')) {
      return json(
        {
          ok: true,
          app: 'luna-chat-ai',
          chatModel: env.CHAT_MODEL ?? DEFAULT_CHAT_MODEL,
          summaryModel: env.SUMMARY_MODEL ?? DEFAULT_SUMMARY_MODEL,
        },
        200,
        origin,
      )
    }

    if (req.method === 'POST' && (path === '/v1/chat/completions' || path === '/chat/completions')) {
      const originOk = !!origin && ALLOWED_ORIGINS.has(origin)
      if (!originOk && !hasValidToken(req, env)) {
        return apiError(403, 'ไม่อนุญาตให้เรียกใช้จากแหล่งนี้', 'forbidden', origin)
      }
      return handleChat(req, env, origin)
    }

    return apiError(404, 'ไม่พบเส้นทางนี้', 'not_found', origin)
  },
}

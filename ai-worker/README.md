# ai-worker — Luna AI ฟรี (Cloudflare Workers AI)

Worker ชื่อ `luna-chat-ai` ให้บริการแบบ OpenAI-compatible สำหรับแอป Luna Chat

- `GET /health` — สถานะ + ชื่อโมเดล
- `POST /v1/chat/completions` — รองรับ `stream: true` (SSE แบบ OpenAI ปิดท้าย `data: [DONE]`) และ `stream: false`
  - ส่ง `luna_task: "summary"` เพื่อใช้โมเดลสรุป

การป้องกัน: CORS และ POST รับเฉพาะ Origin `https://lalune210.github.io`, `http://localhost:5173`, `http://localhost:8787`, `http://localhost:4173` (หรือ `Authorization: Bearer <ACCESS_TOKEN>` ถ้าตั้ง secret `ACCESS_TOKEN`) · จำกัด max_tokens แชท 1024 / สรุป 512 · จำกัดจำนวนข้อความ 60 และความยาวรวม 60,000 ตัวอักษร · เมื่อโควตารายวันหมดตอบ 429 พร้อมข้อความภาษาไทย

Deploy: `npx wrangler deploy` (ต้อง `npx wrangler login` ก่อน) — ไม่มี secret ในโค้ด

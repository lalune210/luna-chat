/** ตรวจจับภาษาแบบง่ายจากชุดอักขระ (ทำงานออฟไลน์ ไม่ต้องใช้ AI) */
export const LANG_LABELS: Record<string, string> = {
  th: 'ไทย',
  en: 'อังกฤษ',
  zh: 'จีน',
  ja: 'ญี่ปุ่น',
  ko: 'เกาหลี',
  lo: 'ลาว',
  km: 'เขมร',
  my: 'พม่า',
  vi: 'เวียดนาม',
  ru: 'รัสเซีย',
  ar: 'อาหรับ',
  hi: 'ฮินดี',
  fr: 'ฝรั่งเศส',
  de: 'เยอรมัน',
  es: 'สเปน',
  other: 'อื่น ๆ',
}

export function langLabel(code: string) {
  return LANG_LABELS[code] ?? code
}

const RANGES: [string, RegExp][] = [
  ['th', /[\u0E00-\u0E7F]/g],
  ['lo', /[\u0E80-\u0EFF]/g],
  ['km', /[\u1780-\u17FF]/g],
  ['my', /[\u1000-\u109F]/g],
  ['ja', /[\u3040-\u30FF]/g],
  ['ko', /[\uAC00-\uD7AF\u1100-\u11FF]/g],
  ['zh', /[\u4E00-\u9FFF]/g],
  ['ru', /[\u0400-\u04FF]/g],
  ['ar', /[\u0600-\u06FF]/g],
  ['hi', /[\u0900-\u097F]/g],
  ['vi', /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi],
]

export function detectLanguages(text: string): string[] {
  const found: Record<string, number> = {}
  for (const [code, re] of RANGES) {
    const n = text.match(re)?.length ?? 0
    if (n) found[code] = n
  }
  // ถ้ามีคันจิ/ฮันจิร่วมกับคานะ ให้ถือเป็นญี่ปุ่น
  if (found.ja && found.zh) {
    found.ja += found.zh
    delete found.zh
  }
  const latinWords = text.match(/\b[A-Za-z]{3,}\b/g)?.length ?? 0
  if (latinWords >= 2 && !found.vi) found.en = latinWords
  // อักษรที่ไม่ใช่ละติน: พบตั้งแต่ 2 ตัวขึ้นไปถือว่ามีภาษานั้น / อังกฤษ: ต้องมีอย่างน้อย 2 คำ
  return Object.entries(found)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([c]) => c)
}

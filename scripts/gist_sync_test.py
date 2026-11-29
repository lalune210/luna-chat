"""ทดสอบซิงค์ผ่าน GitHub Gist แบบ end-to-end (2-3 อุปกรณ์จำลอง)
ใช้: GH_TOKEN=<token สิทธิ์ gist> python3 scripts/gist_sync_test.py [APP_URL]
หลังทดสอบควรลบ gist ที่สร้าง (สคริปต์พิมพ์ id ออกมา) — token ไม่ถูกบันทึกลงไฟล์ใด ๆ"""
import asyncio, os, sys
from playwright.async_api import async_playwright

APP = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/luna-chat/'
TOKEN = os.environ['GH_TOKEN']
PASS = 'gist-test-moon-owl-4821'
COUNT = "new Promise(r=>{const q=indexedDB.open('luna-chat');q.onsuccess=()=>{const t=q.result.transaction('chats').objectStore('chats').getAll();t.onsuccess=()=>r(t.result.filter(c=>!c.deleted).map(c=>c.title).sort())}})"

async def device(b, name, passphrase=PASS):
    ctx = await b.new_context(viewport={'width': 1280, 'height': 860})
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: print(name, 'pageerror', e))
    await pg.goto(APP)
    await pg.wait_for_selector('.start-card')
    return pg

async def configure(pg, passphrase=PASS):
    await pg.goto(APP + '#/settings')
    await pg.click('text=GitHub Gist (แนะนำ)')
    await pg.fill('input[placeholder^="github_pat_"]', TOKEN)
    await pg.fill('input[placeholder="อย่างน้อย 12 ตัวอักษร"]', passphrase)
    await pg.locator('input[placeholder="อย่างน้อย 12 ตัวอักษร"]').blur()

async def sync(pg):
    await pg.goto(APP + '#/settings')
    before = await pg.locator('text=สถานะ:').text_content()
    await pg.click('text=ซิงค์ตอนนี้')
    await pg.wait_for_function("(b)=>{const el=[...document.querySelectorAll('p')].find(p=>p.textContent.startsWith('สถานะ:'));return el && el.textContent!==b && !el.textContent.includes('กำลังซิงค์')}", arg=before, timeout=60000)
    await pg.wait_for_timeout(300)
    return await pg.locator('text=สถานะ:').text_content()

async def new_chat(pg, char, text):
    await pg.goto(APP + '#/')
    await pg.locator('.start-card', has_text=char).first.click()
    await pg.fill('.composer textarea', text)
    await pg.click('.btn.send')
    await pg.wait_for_selector('.saved-hint', timeout=20000)

async def main():
    ok = True
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        A = await device(b, 'A'); B = await device(b, 'B')
        await new_chat(A, 'ลูน', 'อุปกรณ์ A: วางแผนเที่ยวเชียงใหม่')
        await new_chat(B, 'ลูน่า', 'อุปกรณ์ B: คุยเรื่องเพื่อน')
        await configure(A); print('A sync1:', await sync(A))
        await configure(B); print('B sync1:', await sync(B))
        print('A sync2:', await sync(A))
        a, bb = await A.evaluate(COUNT), await B.evaluate(COUNT)
        print('A chats:', a); print('B chats:', bb)
        ok &= a == bb and len(a) == 2
        # ลบแชทบน A แล้วซิงค์ → B ต้องหายด้วย
        await A.goto(APP + '#/')
        await A.locator('.chat-item').first.click()
        A.once('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await A.click('button[aria-label="เมนู"]'); await A.click('text=🗑️ ลบแชท')
        await A.wait_for_timeout(500)
        print('A sync3 (delete):', await sync(A)); print('B sync2:', await sync(B))
        a, bb = await A.evaluate(COUNT), await B.evaluate(COUNT)
        print('after delete A:', a, 'B:', bb)
        ok &= a == bb and len(a) == 1
        # รหัสซิงค์ผิด
        C = await device(b, 'C')
        await configure(C, 'wrong-passphrase-0000')
        st = await sync(C)
        print('C wrong pass:', st)
        ok &= 'ถอดรหัสไม่ได้' in st
        await A.goto(APP + '#/settings')
        await A.screenshot(path='/workspace/luna-chat-screenshots/gist-sync-settings.png', full_page=True)
        gid = await A.evaluate("Object.entries(localStorage).find(([k])=>k.startsWith('luna-chat:gist-id:'))?.[1]")
        print('GIST_ID', gid)
        await b.close()
    print('RESULT', 'PASS' if ok else 'FAIL')

asyncio.run(main())

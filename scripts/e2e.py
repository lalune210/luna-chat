"""ทดสอบหน้าจอ + ถ่ายภาพหน้าจอ: python3 scripts/e2e.py [APP_URL] [SYNC_URL]"""
import asyncio, sys
from playwright.async_api import async_playwright

APP = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
SYNC = sys.argv[2] if len(sys.argv) > 2 else ''
OUT = '/workspace/luna-chat-screenshots'
errors = []

async def chat_flow(page, char_name, text):
    await page.goto(APP + '#/')
    await page.locator('.start-card', has_text=char_name).first.click()
    await page.wait_for_selector('.composer textarea')
    await page.fill('.composer textarea', text)
    await page.click('.btn.send')
    await page.wait_for_selector('.saved-hint', timeout=20000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        # ---------- desktop ----------
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        page = await ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        await page.goto(APP)
        await page.wait_for_selector('.start-card')
        await page.screenshot(path=f'{OUT}/01-desktop-home.png')

        await chat_flow(page, 'ลูน่า', 'เพื่อนร่วมงานชอบพูดแทรกตอนประชุม ควรวางตัวยังไงดีคะ')
        await page.fill('.composer textarea', 'แล้วถ้าเขาเป็นหัวหน้าล่ะ')
        await page.click('.btn.send')
        await page.wait_for_timeout(3500)
        await page.screenshot(path=f'{OUT}/02-desktop-chat-luna.png')
        await page.click('button[title="บันทึกสรุปของแชทนี้"]')
        await page.wait_for_selector('.note-panel .note-card')
        await page.screenshot(path=f'{OUT}/03-desktop-chat-with-summary.png')

        await chat_flow(page, 'ลูน', 'อยากเริ่มเรียนภาษาจีน 你好 ควรเริ่มจากอะไร')
        await chat_flow(page, 'ดับเบิ้ล', 'ควรลาออกจากงานประจำไปทำธุรกิจส่วนตัวไหม')
        await chat_flow(page, 'ผู้สรรสร้าง', 'อยากทำคาเฟ่ธีมดวงจันทร์')
        await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{OUT}/04-desktop-chat-creator.png')

        await page.goto(APP + '#/notes')
        await page.wait_for_selector('.note-card')
        await page.click('text=ตัวกรอง')
        await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/05-desktop-notes.png')
        n = await page.locator('.note-grid .note-card').count()
        print('notes on page:', n)
        await page.locator('.chip', has_text='จีน').first.click()
        await page.wait_for_timeout(300)
        print('notes filtered by Chinese:', await page.locator('.note-grid .note-card').count())
        await page.locator('.note-grid .note-card').first.click()
        await page.wait_for_selector('.modal')
        await page.screenshot(path=f'{OUT}/06-desktop-note-detail.png')
        await page.click('text=ไปที่แชทนี้')
        await page.wait_for_selector('.composer textarea')
        print('jump to chat ok:', '#/chat/' in page.url)

        await page.goto(APP + '#/characters')
        await page.wait_for_selector('.char-card')
        await page.screenshot(path=f'{OUT}/07-desktop-characters.png')
        await page.goto(APP + '#/characters/new')
        await page.fill('input[placeholder="เช่น ครูมิว"]', 'ครูมิว')
        await page.fill('textarea[placeholder^="เช่น ครูสอนภาษาจีน"]', 'ครูสอนภาษาจีนใจดี อธิบายพินอินและวรรณยุกต์ละเอียด')
        await page.click('text=สร้างบุคลิกจากคำอธิบาย')
        await page.wait_for_timeout(400)
        await page.screenshot(path=f'{OUT}/08-desktop-character-editor.png', full_page=True)
        await page.click('text=💾 บันทึก')
        await page.wait_for_selector('.char-card >> text=ครูมิว')
        print('custom character saved ok')

        await page.goto(APP + '#/settings')
        await page.wait_for_selector('text=ผู้ให้บริการ AI')
        await page.screenshot(path=f'{OUT}/09-desktop-settings.png', full_page=True)

        # dark mode
        await page.click('text=🌙 มืด')
        await page.goto(APP + '#/')
        await page.locator('.chat-item').first.click()
        await page.wait_for_timeout(800)
        await page.screenshot(path=f'{OUT}/10-desktop-dark-chat.png')
        await page.click('text=ตามระบบ') if False else None
        state = await ctx.storage_state()

        # ---------- tablet ----------
        tctx = await b.new_context(viewport={'width': 820, 'height': 1180}, device_scale_factor=1, has_touch=True)
        tp = await tctx.new_page()
        await chat_flow(tp, 'ดับเบิ้ล', 'ควรซื้อรถยนต์ไฟฟ้าหรือรถน้ำมันดี')
        await tp.wait_for_timeout(800)
        await tp.screenshot(path=f'{OUT}/16-tablet-chat-double.png')

        # ---------- mobile (fresh profile, mock data generated) ----------
        mctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        mp = await mctx.new_page()
        mp.on('pageerror', lambda e: errors.append(str(e)))
        await mp.goto(APP)
        await mp.wait_for_selector('.start-card')
        await chat_flow(mp, 'ลูน', 'วางแผนออมเงินเดือนละ 5,000 บาทยังไงดี')
        await mp.wait_for_timeout(500)
        await mp.screenshot(path=f'{OUT}/12-mobile-chat-loon.png')
        await chat_flow(mp, 'ลูน่า', 'รู้สึกเหนื่อยกับความสัมพันธ์')
        await mp.goto(APP + '#/')
        await mp.wait_for_timeout(500)
        await mp.screenshot(path=f'{OUT}/11-mobile-home.png')
        await mp.goto(APP + '#/notes')
        await mp.wait_for_selector('.note-card')
        await mp.screenshot(path=f'{OUT}/13-mobile-notes.png')
        await mp.goto(APP + '#/characters')
        await mp.wait_for_selector('.char-card')
        await mp.screenshot(path=f'{OUT}/14-mobile-characters.png')
        await mp.goto(APP + '#/settings')
        await mp.wait_for_timeout(400)
        await mp.screenshot(path=f'{OUT}/15-mobile-settings.png')

        # tablet screenshot using mobile-created data is separate; reuse desktop data
        await tp.goto(APP + '#/notes')
        await tp.wait_for_selector('.note-card')
        await tp.screenshot(path=f'{OUT}/17-tablet-notes.png')

        # ---------- sync e2e ----------
        if SYNC:
            for c, pg in ((ctx, page), (mctx, mp)):
                await pg.goto(APP + '#/settings')
                await pg.fill('input[placeholder^="เช่น http://192"]', SYNC)
                await pg.fill('input[placeholder="อย่างน้อย 12 ตัวอักษร"]', 'test-moon-owl-lotus-123')
                await pg.click('text=ซิงค์ตอนนี้')
                await pg.wait_for_selector('text=/รับ \\d+\\)/', timeout=30000)
            # desktop again to pull mobile's changes
            await page.click('text=ซิงค์ตอนนี้')
            await page.wait_for_timeout(4000)
            await page.screenshot(path=f'{OUT}/18-desktop-settings-synced.png')
            dchats = await page.evaluate("new Promise(r=>{const q=indexedDB.open('luna-chat');q.onsuccess=()=>{const t=q.result.transaction('chats').objectStore('chats').getAll();t.onsuccess=()=>r(t.result.filter(c=>!c.deleted).length)}})")
            mchats = await mp.evaluate("new Promise(r=>{const q=indexedDB.open('luna-chat');q.onsuccess=()=>{const t=q.result.transaction('chats').objectStore('chats').getAll();t.onsuccess=()=>r(t.result.filter(c=>!c.deleted).length)}})")
            print('chats after sync desktop/mobile:', dchats, mchats)
        await b.close()
    print('errors:', errors[:10])

asyncio.run(main())

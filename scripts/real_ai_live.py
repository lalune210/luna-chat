"""ทดสอบเว็บจริง -> Worker จริง -> Workers AI: python3 scripts/real_ai_live.py [URL]"""
import asyncio, sys, json
from playwright.async_api import async_playwright
APP = sys.argv[1] if len(sys.argv) > 1 else 'https://lalune210.github.io/luna-chat/'
OUT = '/workspace/luna-chat-screenshots'

async def run(b, mobile, shot):
    if mobile:
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    else:
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900})
    # จำลองผู้ใช้เดิมที่เคยตั้งโหมดสาธิตไว้
    await ctx.add_init_script("if(!localStorage.getItem('luna-chat:settings')) localStorage.setItem('luna-chat:settings', JSON.stringify({provider:'mock', baseUrl:'', model:'demo'}))")
    pg = await ctx.new_page()
    errs, reqs = [], []
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type in ('error', 'warning') and errs.append(m.type + ': ' + m.text))
    pg.on('response', lambda r: 'workers.dev' in r.url and reqs.append(f'{r.request.method} {r.url} -> {r.status}'))
    await pg.goto(APP)
    await pg.wait_for_selector('.start-card')
    st = json.loads(await pg.evaluate("localStorage.getItem('luna-chat:settings') || '{}'"))
    print(('mobile' if mobile else 'desktop'), 'provider after migration:', st.get('provider'), st.get('baseUrl'))
    results = {}
    for char, q in [('ลูน', 'อยากเริ่มออกกำลังกาย แต่ไม่มีเวลาเลย ควรทำยังไงดี'), ('ลูน่า', 'แฟนไม่ค่อยตอบแชทช่วงนี้ ฉันรู้สึกน้อยใจมาก ควรคุยกับเขายังไงดี')]:
        await pg.goto(APP + '#/')
        await pg.locator('.start-card', has_text=char).first.click()
        await pg.wait_for_selector('.composer textarea')
        await pg.fill('.composer textarea', q)
        await pg.click('.btn.send')
        # จับภาพระหว่างสตรีม
        try:
            await pg.wait_for_selector('.typing', timeout=15000)
            await pg.wait_for_selector('.typing', state='detached', timeout=120000)
        except Exception:
            pass
        await pg.wait_for_selector('.saved-hint', timeout=120000)
        await pg.wait_for_timeout(2500)
        reply = await pg.locator('.msg.assistant .bubble .md').last.inner_text()
        results[char] = reply
        print(f'--- {char} reply ({len(reply)} chars):')
        print(reply[:900])
        if char == 'ลูน':
            await pg.screenshot(path=shot)
    await pg.goto(APP + '#/notes')
    await pg.wait_for_selector('.note-card')
    notes = await pg.locator('.note-card').all_inner_texts()
    print('notes:', len(notes))
    for n in notes:
        print('  *', n.replace('\n', ' | ')[:300])
    print('worker requests:', reqs)
    print('console errors:', errs)
    await ctx.close()
    return results

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        await run(b, False, f'{OUT}/real-ai-desktop.png')
        await run(b, True, f'{OUT}/real-ai-mobile.png')
        await b.close()
asyncio.run(main())

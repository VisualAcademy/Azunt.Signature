"""Standalone signature dialog, without Editor, Bootstrap or IRW dependencies."""
import asyncio, base64, os, re
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1] / "src" / "Azunt.Signature"
R=(ROOT/'Components/AzuntSignatureDialog.razor').read_text()
MARKUP=re.search(r'<dialog @ref="_dialog".*?</dialog>',R,re.S).group().replace('@Title','Digital Signature').replace('@InsertButtonText','Insert Signature')
CSS=(ROOT/'wwwroot/css/azunt-signature.css').read_text()
MODULE='data:text/javascript;base64,'+base64.b64encode((ROOT/'wwwroot/js/azunt-signature.js').read_bytes()).decode()
async def main():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.environ.get('AZUNT_CHROMIUM_PATH') or ('/usr/bin/chromium' if Path('/usr/bin/chromium').exists() else None),args=['--no-sandbox'] if os.name!='nt' else [])
        try:
            page=await browser.new_page(viewport={'width':375,'height':580})
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            await page.set_content(MARKUP.replace('@ref="_dialog"','id="a"')+MARKUP.replace('@ref="_dialog"','id="b"'))
            await page.add_style_tag(content=CSS)
            await page.evaluate('''async url=>{window.m=await import(url);window.results={};window.start=id=>{results[id]='pending';m.captureSignature(document.getElementById(id)).then(v=>results[id]=v)}}''',MODULE)
            await page.evaluate('start("a")')
            a=page.locator('#a'); b=page.locator('#b')
            assert await a.evaluate('d=>d.open') and not await b.evaluate('d=>d.open')
            assert await a.evaluate('d=>m.captureSignature(d).then(v=>v===null)')
            box=await a.bounding_box(); assert box['x']>=0 and box['x']+box['width']<=375
            await a.locator('[data-signature-mode="type"]').click(); await a.locator('input').fill('Test Name')
            assert await a.locator('[data-signature-action="insert"]').is_enabled()
            await a.locator('[data-signature-action="insert"]').click(); await page.wait_for_function('typeof results.a==="string" && results.a.startsWith("data:image/png;base64,")')
            assert await page.evaluate('results.a.length<=20000')
            await page.evaluate('start("b")'); assert await b.evaluate('d=>d.open') and not await a.evaluate('d=>d.open')
            await b.locator('[data-signature-mode="type"]').click(); assert await b.locator('input').input_value()==''
            await b.locator('input').fill('Other Name'); await page.keyboard.press('Escape'); await page.wait_for_function('results.b===null')
            await page.evaluate('start("a")'); assert await a.locator('[data-signature-mode="draw"]').get_attribute('aria-pressed')=='true'
            canvas=a.locator('canvas'); bounds=await canvas.bounding_box()
            x,y=bounds['x']+20,bounds['y']+20
            await page.mouse.move(x,y); await page.mouse.down()
            await page.mouse.move(x+45,y+20,steps=5); await page.mouse.move(x+90,y+5,steps=5); await page.mouse.up()
            insert=a.locator('[data-signature-action="insert"]')
            assert await insert.is_enabled()
            drawn=await canvas.evaluate('c=>c.toDataURL()')
            await a.locator('[data-signature-mode="type"]').click()
            assert not await insert.is_enabled()
            await a.locator('input').fill('Typed Name')
            await a.locator('[data-signature-mode="draw"]').click()
            assert await canvas.evaluate('c=>c.toDataURL()')==drawn
            await insert.click()
            await page.wait_for_function('typeof results.a==="string" && results.a.startsWith("data:image/png;base64,")')
            await page.evaluate('start("a")')
            await page.evaluate('document.getElementById("a").remove()'); await page.wait_for_function('results.a===null')
            await page.evaluate('start("b")'); await page.evaluate('m.cancelSignature(document.getElementById("b"))'); await page.wait_for_function('results.b===null')
            assert not errors,errors
            print('PASS: standalone dialog, Draw/Type, mode preservation, mobile layout, PNG, duplicate guard, separate instances, reset, Escape, DOM removal, external cancel')
        finally: await browser.close()
if __name__=='__main__': asyncio.run(main())

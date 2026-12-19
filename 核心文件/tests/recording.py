"""Chrome's file-backed microphone only. No hardware recording, no cloud."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import subprocess, os



root=Path(__file__).resolve().parents[1]
fixture=Path('C:/Aurabot/gpt-sovits/dataset/voice2.wav')
assert fixture.is_file()
service=subprocess.Popen(['node','server/main.js'],cwd=root,env={**os.environ,'SAIG_PORT':'3154','SAIG_NO_WARM':'1'})
url='http://127.0.0.1:3154'
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+str(fixture)])
        page=browser.new_page()
        page.goto(url)
        page.evaluate("localStorage.setItem('muted','yes')")
        page.reload()
        page.click('#start')
        page.click('#mic')
        page.get_by_text('录音中',exact=False).first.wait_for(timeout=5000)
        page.wait_for_timeout(4000)
        with page.expect_response('**/api/voice/asr',timeout=50000) as resp:
            page.click('#mic')
        assert resp.value.ok,resp.value.status
        page.wait_for_function("document.querySelector('#answer').value.length > 0")
        page.fill('#answer','主营汽车配件加工')
        page.click('#send')
        page.get_by_text('主营汽车配件加工',exact=True).first.wait_for()
        print('PASS Chrome MediaRecorder -> local ASR -> editable draft -> corrected text submitted')
        browser.close()
finally:
    service.terminate()
    service.wait(timeout=10)
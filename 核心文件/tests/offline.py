"""Isolate browser requests to loopback. Test failure handling without changing host connectivity."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,subprocess

service=subprocess.Popen(['node','server/main.js'],cwd=Path(__file__).resolve().parents[1],
                         env={**os.environ,'SAIG_PORT':'3155','SAIG_VOICE':'off'})
origin='http://127.0.0.1:3155'
try:
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome')
        page=b.new_page(viewport={'width':1366,'height':768})
        unexpected=[]
        def local_only(route):
            if route.request.url.startswith(origin+'/'):
                route.continue_()
            else:
                unexpected.append(route.request.url.split(':')[0])
                route.abort()
        page.route('**/*',local_only)
        page.goto(origin)
        page.click('#start')
        page.wait_for_selector('#answer')
        page.fill('#answer','我们是机械加工厂，团队40人，维修记录很难查找')
        page.route('**/turn',lambda route:route.abort(),times=1)
        page.click('#send')
        page.locator('#notice button').click(timeout=5000)
        page.locator('.count').filter(has_text='2 /').wait_for(timeout=5000)
        page.reload()
        page.wait_for_selector('#answer')
        assert '2 /' in page.inner_text('.count')
        page.click('#finish')
        page.click('#confirm')
        assert '维修记录检索' in page.inner_text('[data-rec="0"]')
        page.once('dialog',lambda d:d.accept())
        page.click('#home')
        page.click('[data-case=yunfan]')
        page.wait_for_selector('#copyPrompt')
        assert '虚构案例回放' in page.inner_text('header')
        assert 'keine Erstattung' in page.inner_text('.practice')
        page.click('#backProfile')
        page.wait_for_selector('#confirm')
        page.click('#confirm')
        with page.expect_download() as dl:
            page.click('#download')
        assert dl.value.path().read_bytes().startswith(b'%PDF-')
        assert not unexpected,unexpected
        b.close()
        print('PASS browser loopback-only, voice disabled, interrupted submission/retry, refresh, live and labeled replay, PDF')
finally:
    service.terminate()
    service.wait(timeout=10)
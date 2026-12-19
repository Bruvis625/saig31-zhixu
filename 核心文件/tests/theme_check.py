"""Check local UI and capture the six theme views without sending audio or cloud requests."""
from pathlib import Path
import os, subprocess
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
out=root/'evidence'/'screens'
out.mkdir(parents=True,exist_ok=True)
proc=subprocess.Popen(['node','server/main.js'],cwd=root,env={**os.environ,'SAIG_PORT':'0','SAIG_CHECK_ONLY':'1','SAIG_NO_WARM':'1'},stdout=subprocess.PIPE,stdin=subprocess.PIPE)
try:
    base=proc.stdout.readline().split()[-1].decode()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        for width,height in [(1440,900),(390,844),(320,720),(768,1024)]:
            a=browser.new_page(viewport={'width':width,'height':height},color_scheme='light')
            a.set_default_timeout(5000)
            errors=[]
            a.on('pageerror',lambda e:errors.append(str(e)))
            def check(where):
                assert a.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,where)
                assert a.is_visible('#themeToggle')
            def shot(name):
                a.screenshot(path=out/(name+'.png'),animations='disabled',full_page=True)
            a.goto(base)
            a.wait_for_selector('#start')
            check('home')
            expect(a.locator('html')).to_have_attribute('data-theme','light')
            if width==1440:shot('01-desktop-light')
            if width==390:shot('03-mobile-light')
            a.click('#themeToggle')
            a.reload()
            expect(a.locator('html')).to_have_attribute('data-theme','dark')
            a.wait_for_selector('#start')
            check('dark home')
            if width==1440:shot('02-desktop-dark')
            if width==390:shot('04-mobile-dark')
            a.click('.serviceTools summary')
            assert a.locator('.serviceTools>div').bounding_box()['x']>=0
            a.click('.serviceTools summary')
            a.evaluate('''async()=>{await callRecordings.save({id:"theme-test",at:Date.now(),ms:1000,type:"audio/webm"},0,new Blob(["test"]))}''')
            a.reload()
            a.click('.recordings summary')
            check('recordings')
            a.once('dialog',lambda d:d.accept())
            a.click('.recordings button:last-of-type')
            a.wait_for_selector('.recordings',state='detached')
            a.click('[data-case=xinghe]')
            a.wait_for_selector('#copyPrompt')
            check('sample')
            if width==1440:shot('05-report-dark')
            a.click('#quoteTab')
            check('quote')
            a.click('#backProfile')
            check('profile')
            a.click('[data-edit="limits"]')
            check('dialog')
            a.click('#cancelEdit')
            a.click('#new')
            a.click('#start')
            a.wait_for_selector('#answer')
            check('text')
            a.fill('#answer','我们开了三家餐厅，周末排班经常缺人。')
            a.click('#send')
            a.wait_for_selector('body:not([aria-busy])')
            a.click('#new')
            a.click('.recent button')
            a.wait_for_selector('#answer')
            check('resume')
            a.click('#new')
            for path in ('omni','pair','line','mobile'):
                a.goto(base+'/'+path+'.html')
                a.wait_for_selector('#themeToggle')
                check(path)
                expect(a.locator('html')).to_have_attribute('data-theme','dark')
                if path=='omni' and width==390:
                    a.wait_for_selector('#options[open]')
                    a.click('#options summary')
                    shot('06-call-dark')
                a.click('#themeToggle')
                expect(a.locator('html')).to_have_attribute('data-theme','light')
                a.click('#themeToggle')
            assert not errors,errors
            print('PASS themes',width,flush=True)
            a.close()
        browser.close()
finally:
    proc.stdin.close()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(timeout=5)

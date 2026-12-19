"""Run after starting the local service. Uses only fictional inputs and no cloud consent."""
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from datetime import datetime, timezone, timedelta
from tempfile import TemporaryDirectory

import pymupdf
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "delivery/demo"
EXAMPLES = ROOT / "delivery/examples"
DEMO.mkdir(parents=True, exist_ok=True)
EXAMPLES.mkdir(parents=True, exist_ok=True)
URL = 'http://127.0.0.1:' + (str(int(sys.argv[1])) if len(sys.argv)>1 else '3131')
CASES = json.loads(subprocess.check_output(
    ['node','--input-type=module','-e',
     'import {cases} from "./cases/index.js"; console.log(JSON.stringify(cases))'],
    cwd=ROOT
))
stamp = lambda: datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='milliseconds')


def submit(page, selector, path):
    with page.expect_response(lambda r: r.url.endswith(path) and r.request.method == 'POST') as response:
        page.locator(selector).click()
    message = response.value.json()
    assert response.value.ok, message
    page.locator('body[aria-busy=true]').wait_for(state='detached')
    return message


def run_case(browser, key, data, folder, log):
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, locale='zh-CN')
    page = ctx.new_page()
    page.set_default_timeout(9000)
    page.goto(URL)
    page.locator('#start').wait_for()
    first = key == 'xinghe'
    def shot(name):
        page.mouse.move(1,1)
        page.screenshot(path=DEMO / (name+'.png'), animations='disabled')
    log['start'] = stamp()
    t0 = time.perf_counter()
    s = submit(page, '#start','/api/sessions')
    assert s['mode']=='live' and not s.get('cloudConsent')
    if '静音' in page.locator('#mute').inner_text():
        page.click('#mute')
    for _ in range(10):
        if s['status']!='interviewing': break
        field=s['nextField']
        answer=data['answers'][field]
        if first and field=='limits': answer='门店系统可以通过接口读取。'
        if answer: page.fill('#answer',answer)
        if first: page.wait_for_timeout(450)  # keep the progress indicator visible during projection captures
        if first and field=='data': shot('01-业务访谈')
        s=submit(page, '#send' if answer else '#skip','/turn')
    assert s['status']=='review' and 1<=s['askedCount']<=10, s
    if first:
        log['originalLimits']=s['profile']['limits']['value']
        page.click('[data-edit="limits"]')
        page.fill('#editText',data['answers']['limits'])
        s=submit(page,'#saveEdit','/turn')
        assert '只能导入 Excel' in s['profile']['limits']['value']
        shot('02-画像核对')
    log.update(questions=s['askedCount'],engine=s['engine'])
    report=submit(page,'#confirm','/report')
    page.locator('#quoteTab').wait_for()
    recs=report['recommendations']
    assert len(recs)==3 and report['fictional']
    if first: shot('03-试点建议')
    page.click('#quoteTab')
    if first: shot('04-报价明细')
    with page.expect_download(timeout=55000) as event:
        page.click('#download')
    download=event.value
    path=folder / (data['company']+'（虚构）-企业AI转型诊断.pdf')
    download.save_as(path)
    with pymupdf.open(path) as pdf:
        doc=''.join(p.get_text() for p in pdf)
        assert pdf[0].get_pixmap().width>0 and '虚构' in doc and data['company'] in doc
        log.update(end=stamp(),elapsedSeconds=round(time.perf_counter()-t0,3),pages=len(pdf),
                   filename=download.suggested_filename)
    assert log['elapsedSeconds']<=1200
    if first:
        viewer=ctx.new_page()
        viewer.goto(path.as_uri()+'#page=1&zoom=100')
        viewer.wait_for_timeout(1700)
        viewer.screenshot(path=DEMO/'05-下载后打开.png')
    log['results']=[]
    for i,rec in enumerate(recs):
        page.click(f'[data-rec="{i}"]')
        page.click('#quoteTab')
        html=page.locator('main').inner_text()
        q=rec['quote']
        days=[sum(t['days'][i] for t in q['tasks']) for i in (0,1)]
        assert days==q['days']
        assert [d*r for d,r in zip(days,q['rate'])]==q['fee']
        assert [d+q['waitDays'] for d in days]==q['duration']
        for value in q['fee']:
            for surface in (html,doc):
                assert str(value) in re.sub(r'[,，\s]','',surface), (value,surface[:600])
        assert all(rec[k] for k in ('inputs','steps','outputExample','owner','review','exceptions','acceptance','sourceTurnIds'))
        assert set(rec['sourceTurnIds']) <= {m.get('turnId') for m in s['messages'] if m['role']=='user'}
        log['results'].append(dict(title=rec['title'],days=days,fee=q['fee'],duration=q['duration']))
    (folder/(data['company']+'（虚构）-访谈画像与报告.json')).write_text(
        json.dumps(dict(fictional=True,interview=s['messages'],profile=s['profile'],report=report),
                   ensure_ascii=False,indent=2),encoding='utf8')
    ctx.close()


def main():
    logs=[]
    with sync_playwright() as pw, TemporaryDirectory() as temp:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        for key,data in CASES.items():
            item={'company':data['company'],'fictional':True}
            logs.append(item)
            try:
                run_case(browser,key,data,Path(temp) if key=='other' else EXAMPLES,item)
                item['ok']=True
            except Exception as exc:
                item.update(ok=False,failedAt=stamp(),error=type(exc).__name__)
                raise
            finally:
                (DEMO/'timings.json').write_text(json.dumps({
                    'method':'全新浏览器上下文，从点击开始到下载文件在本地打开并渲染首屏。自动填入虚构文字，含页面操作及首例每问 0.45 秒截图阅读停顿，不含人工思考、口述、语音和云模型耗时。第四家为临时测试。后续复算及核对不计入时长。',
                    'runs':logs},ensure_ascii=False,indent=2),encoding='utf8')
                print(item,flush=True)
        browser.close()


if __name__=='__main__':
    main()



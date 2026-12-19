"""Public files only. Exercise an isolated file:// copy with network disabled."""
from pathlib import Path
import re,sys,subprocess,tempfile,shutil,zipfile
from playwright.sync_api import sync_playwright
import pymupdf

root=Path(__file__).resolve().parents[1]
dest=root.parent
subprocess.run([sys.executable,'tests/portable.py'],cwd=root,check=True)
readme="""# 知序 · 企业 AI 转型快速诊断

**下载 ZIP 后解压，双击「双击使用.html」**，用较新版本的桌面 Chrome 或 Edge 打开。仅复制这一个 HTML 文件也可以使用。网页内含全部界面和可阅读的 JavaScript 源码，无需安装开发环境、注册或填写密钥。

## 五分钟演示

1. 前一分钟选择文字诊断，输入「我们是一家连锁餐饮企业，有八家店，巡店整改经常漏跟」。
2. 用两分钟回答流程、数据和试点需求等问题。系统按已知信息跳题，最多十问。也可以提前结束，缺失字段会标为待确认。
3. 用一分钟核对画像，点击任意字段修改，确认生成报告。依次查看三项建议的实施步骤和人天报价。
4. 最后一分钟点「下载报告」，得到独立 HTML 文件。需要 PDF 时点「打印 / 保存 PDF」，在打印窗口选择另存为 PDF。也可从首页直接回放三个虚构案例。

## 能力范围

文字访谈、规则匹配、估价、报告生成在浏览器内完成，可断网使用。页面刷新或关闭后不会恢复本次访谈，请先下载报告。报价依据为演示团队假设的人天和费率，实际需另行核实。

语音访谈为可选功能，需要浏览器支持中文朗读和语音识别。识别可能联网并由浏览器提供商处理音频，请获得受访者同意。不可用时请使用文字或系统输入法听写。请勿输入个人敏感信息或商业机密。

本版不含第三方大模型密钥、本地语音模型、手机配对服务或运营商电话接入。样例企业和访谈内容均为虚构。
"""
with tempfile.TemporaryDirectory(prefix='saig31-public-') as temp,sync_playwright() as pw:
    folder=Path(temp)
    pagefile=folder/'双击使用.html'
    shutil.copyfile(dest/pagefile.name,pagefile)
    errors=[]
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(offline=True,viewport={'width':1440,'height':960})
    page.set_default_timeout(4500)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda req:errors.append(req.url) if req.url.startswith('http') else None)
    page.goto(pagefile.as_uri())
    assert page.locator('#talk').bounding_box()['x']<600
    page.click('#start')
    for t in ['我们主营连锁餐饮','八家门店','巡店整改容易遗漏']:
        page.fill('#answer',t)
        page.click('#send')
    shots=folder/'关键截图'
    shots.mkdir()
    def shot(name):page.screenshot(path=str(shots/(name+'.png')),full_page=True)
    shot('01-业务访谈')
    page.click('#finish')
    page.click('[data-edit=limits]')
    page.fill('#editText','仅可读取 Excel 表格')
    page.click('#saveEdit')
    page.wait_for_selector('#editor',state='hidden')
    shot('02-画像核对')
    page.click('#confirm')
    page.wait_for_selector('#quoteTab')
    shot('03-试点建议')
    page.click('#quoteTab')
    assert page.locator('[data-rec]').count()==3
    shot('04-报价明细')
    with page.expect_download() as d:page.click('#download')
    report=folder.parent/(folder.name+'-report.html')
    d.value.save_as(report)
    assert 'Excel' in report.read_text('utf8')
    page.evaluate("window.printed=false;window.addEventListener('message',e=>{if(e.data==='printed')window.printed=true})")
    page.add_init_script("window.print=()=>parent.postMessage('printed','*')")
    page.click('#printReport')
    page.wait_for_function('window.printed')
    page.goto(report.as_uri())
    assert 'Excel' in page.inner_text('body')
    shot('05-下载后打开')
    report.unlink()
    for idx in range(3):
        page.goto(pagefile.as_uri())
        page.locator('[data-case]').nth(idx).click()
        page.wait_for_selector('#copyPrompt')
        for j in range(3):
            page.locator('[data-rec]').nth(j).click()
            block=page.inner_text('.practice')
            assert all(k in block for k in ('给 AI 的指令','虚构材料','参考输出'))
        page.locator('[data-rec]').first.click()
        page.wait_for_selector('#quoteTab')
        assert page.locator('[data-rec]').count()==3
        with page.expect_download() as d:page.click('#download')
        text=d.value.path().read_text('utf8')
        assert '虚构企业样例' in text and text.count('<h3>实施估算</h3>')==3
        page.set_content(text)
        with pymupdf.open(stream=page.pdf(prefer_css_page_size=True,print_background=True),filetype='pdf') as pdf:
            assert len(pdf)==5 and all('虚构材料' in pdf[i].get_text() for i in [1,2,3]) and '报价' in ''.join(p.get_text() for p in pdf)
            print('sample',idx+1,len(pdf),'pages')
    page.add_init_script('''
      window.confirm=()=>true
      window.SpeechRecognition=class {
        start(){setTimeout(()=>this.onresult({results:[[{transcript:"餐饮门店"}]]}),100)}
        abort(){}
      }
      speechSynthesis.speak=u=>setTimeout(()=>u.onend(),50)
    ''')
    page.goto(pagefile.as_uri())
    page.click('#talk')
    page.wait_for_selector('#answer')
    page.wait_for_function("document.body.innerText.includes('餐饮门店')")
    page.click('#finish')
    page.wait_for_selector('#confirm')
    browser.close()
    assert not errors,errors
    (folder/'README.md').write_text(readme,encoding='utf8')
    examples=folder/'样例报告'
    examples.mkdir()
    for f in (root/'delivery/examples').glob('*.pdf'):shutil.copyfile(f,examples/f.name)
    files=[p for p in folder.rglob('*') if p.is_file()]
    assert len(files)==10
    out=dest/'GitHub公开版.zip'
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for f in files:
            if f.suffix in ('.html','.md'):assert not re.search(r'sk-[a-zA-Z0-9_-]{20,}|C:[/\\]Users|\.dpapi|LLM_API_KEY',f.read_text('utf8'),re.I)
            z.write(f,f.relative_to(folder).as_posix())
    print('PASS',out.name,out.stat().st_size)
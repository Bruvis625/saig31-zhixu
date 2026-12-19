"""Build from known project files and run the extracted copy's regression suite."""
import os, re, subprocess, tempfile, zipfile
from pathlib import Path
import pymupdf

root = Path(__file__).resolve().parents[1]
project=root.parent
assert root.name=='核心文件' and project.name=='大模型AI问答'
out=project.with_suffix('.zip')
subprocess.run(['python','tests/portable.py'],cwd=root,check=True)
entries=['README.md','交付索引.md','.gitignore','.gitattributes','青禾餐饮-深度诊断样例.pdf','配置千问语音.cmd','蓝牙通话验证.cmd','双击使用.html','启动服务.bat','诊断主页.url','样例报告.bat','演示资料.bat','计时演示.bat']
folders={'docs','evidence','delivery','web','cases','server','tests','contracts'}
files={'database/schema.sql','database/empty.sqlite','deploy/start.sh','deploy/compose.yaml','deploy/Caddyfile','Dockerfile','.dockerignore','.gitignore','.env.example','package.json','package-lock.json','README.md','配置模型.cmd','通话检测.cmd'}
allowed={'.md','.png','.pdf','.mjs','.js','.html','.css','.py','.json'}
forbidden=re.compile(r'LLM_API_KEY\s*=\s*[^\s#]\S{6,}|sk-[A-Za-z0-9_.-]{20,}|C:[/\\]Users[/\\]666',re.I)
redline=re.compile(r'回本|收益|节省|增收|盈利|利润|百分之|[0-9]\s*[%％]')
stage=out.with_suffix('.zip.building')
with zipfile.ZipFile(stage,'w',compression=zipfile.ZIP_DEFLATED) as z:
    for entry in entries:
        if entry=='诊断主页.url':
            z.writestr(project.name+'/'+entry,'[InternetShortcut]\r\nURL=http://127.0.0.1:3131/\r\n')
        else:z.write(project/entry,project.name+'/'+entry)
    for p in sorted(root.rglob('*')):
        if not p.is_file() or p.is_symlink(): continue
        rel=p.relative_to(root)
        if rel.parts[:2]==('tests','voice') and p.suffix=='.json':continue
        if rel.as_posix() not in {'bluetooth/Probe.cs','bluetooth/Link.cs','bluetooth/AppxManifest.xml','bluetooth/build.cmd','bluetooth/注册本机测试版.cmd'} and rel.as_posix() not in files and not (rel.parts[0] in folders and
            p.suffix in allowed and '__pycache__' not in rel.parts and not p.name.startswith('.')): continue
        if p.suffix=='.pdf':
            with pymupdf.open(p) as doc:
                assert len(doc)==(1 if rel.parts[0]=='docs' else 5)
                text='\n'.join(page.get_text() for page in doc)
                if rel.parts[0]=='delivery': assert '虚构' in text
        elif p.suffix=='.sqlite':
            import sqlite3
            db=sqlite3.connect(p.as_uri()+'?mode=ro',uri=True)
            for name, in db.execute("select name from sqlite_master where type='table'"):
                assert db.execute('select count(*) from "'+name.replace('"','""')+'"').fetchone()[0]==0
            db.close()
            text=''
        elif p.suffix=='.png': text=''
        else: text=p.read_text(encoding='utf-8-sig')
        assert not forbidden.search(text),rel
        if rel.parts[0]=='delivery':
            visible=re.sub(r'<style>.*?</style>', '', text, flags=re.S) if p.suffix=='.html' else text
            assert not redline.search(visible),rel
        z.write(p,project.name+'/'+root.name+'/'+rel.as_posix())
    for name in ['本地运行完整.log','run-2026-12-19T10-18-49-921Z-67928.log','run-2026-12-19T10-20-57-920Z-41460.log','31-知序企业AI诊断台-操作演示.mp4','知序演示.srt','开发历史.bundle']:
        src=project/'验收材料'/name
        if src.is_file():
            if src.suffix=='.log': assert not forbidden.search(src.read_text(encoding='utf-8-sig'))
            z.write(src,project.name+'/验收材料/'+name)
with tempfile.TemporaryDirectory(prefix='saig31-release-') as temp, zipfile.ZipFile(stage) as z:
    assert not any(f.endswith(('.dpapi','.env.local')) for f in z.namelist())
    assert len([f for f in z.namelist() if f.endswith('.pdf') and '/delivery/' in f])==3
    with pymupdf.open(stream=z.read(project.name+'/青禾餐饮-深度诊断样例.pdf'),filetype='pdf') as deep:
        text=''.join(page.get_text() for page in deep)
        assert len(deep)==6 and text.count('人机分工')==3 and '虚构' in text and '停止条件' in text
        assert not redline.search(text) and not forbidden.search(text)
    assert len([f for f in z.namelist() if f.endswith('.png') and '/delivery/demo/' in f])==5
    assert len([f for f in z.namelist() if f.endswith('.png') and '/evidence/screens/' in f])==6
    z.extractall(temp)
    clean=Path(temp)/project.name/root.name
    assert all((clean.parent/name).is_file() for name in entries)
    env={k:v for k,v in os.environ.items() if not k.startswith(('LLM_','SAIG_'))}
    subprocess.run(['python','tests/entries.py'],cwd=clean,env=env,check=True,timeout=60)
    subprocess.run(['node','--test','tests/core.test.js','tests/line.test.js','server/interview/cloud.test.js','tests/sources.test.js','tests/persistence.test.js'],cwd=clean,env=env,check=True,timeout=100)
    subprocess.run(['python','-B','tests/offline.py'],cwd=clean,env=env,check=True,timeout=90)
    subprocess.run(['python','-B','tests/omni.py'],cwd=clean,env=env,check=True,timeout=220)
    subprocess.run(['node','tests/omni_provider.mjs'],cwd=clean,env=env,check=True,timeout=15)
    subprocess.run(['node','tests/omni_dialogue.mjs'],cwd=clean,env=env,check=True,timeout=15)
    assert z.testzip() is None
    count=len(z.namelist())
stage.replace(out)
print('PASS',out.name,count,out.stat().st_size)
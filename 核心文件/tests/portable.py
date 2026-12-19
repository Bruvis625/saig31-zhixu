"""Build a self-contained public edition from the same rules, UI and report template."""
from pathlib import Path
import json,re,zipfile
root=Path(__file__).resolve().parents[1]
dest=root.parent
def read(path):return (root/path).read_text(encoding='utf-8-sig')
def swap(s,start,end,replacement):
    i=s.index(start)
    return s[:i]+replacement+s[s.index(end,i):]
bundle=['const randomUUID=()=>crypto.randomUUID(),configured=()=>false;']
for name,exports in [('contracts/index','fields,fail,validate,prohibited'),('server/llm/guard','SAIGGuard'),('server/interview/index','createSession,turn,labels'),('cases/index','cases'),('server/catalog/index','recommend'),('server/pricing/index','pricingVersion,quote,scopePlan'),('server/service','create,read,update,generate,getReport')]:
    src=re.sub(r'^(import .*|export \{.*)$','',read(name+'.js'),flags=re.M).replace('export ','').replace('.unref()','')
    src=src.replace('本地规则 · 未配置模型','离线规则')
    bundle.append('const {'+exports+'}=(()=>{\n'+src+'\nreturn {'+exports+'}})();')
pdf=read('server/pdf/index.js')
pdf=pdf[pdf.index('const escape'):pdf.index('function print(')]+pdf[pdf.index('function cost'):pdf.index('export async function renderPdf')]
bundle.append('const printable=(()=>{const css='+json.dumps(read('server/pdf/print.css'),ensure_ascii=False)+';\n'+pdf+'\nreturn renderHtml})();')
bundle.append("""
async function api(path,data){
  const [,id,action]=path.split('/')
  if(path==='health')return {}
  const value=path==='sessions'?await create(data):action==='turn'?await update(id,data):action==='report'?generate(id,data):path.startsWith('reports/')?getReport(id):read(id)
  return structuredClone(value)
}
""")
app=re.sub(r'<a href="/line.html".*?</a>','',read('web/app.js')).split('function prepareCall()')[0]
app=swap(app,'async function api(','const errText=',"")
app=swap(app,'  if(!s){\n    const status','  clock();','')
app=swap(app,'<button class="primary" id="omniCall"','<div id="privacy">','''<button class="primary" id="start">开始文字诊断 ${icon('arrow')}</button><button id="talk">语音访谈</button></div>
    ''')
app=swap(app,'function privacy(){','function profile(',"""function privacy(){
  $('#privacy').textContent='免安装版 · 文字诊断离线完成，刷新后清空。语音识别可能需要联网。'
}
""")
app=swap(app,'function persist(){','async function create(caseId)',"function showRecent(){}\nfunction draft(el,fn){el.oninput=fn}\nfunction persist(){}\nfunction restore(){landing()}\n")
app=swap(app,'async function download()','$(\'#editForm\').onsubmit',read('tests/portable.js')+'\n')
app=swap(app,"  case 'omniCall':","  case 'start':","  case 'talk':if(authorize()){automatic=true;muted=false;run(()=>create())}break;\n  case 'printReport':printReport();break;\n")
app=app.replace("muted=localStorage.getItem('muted')!=='no'","muted=true").replace("localStorage.setItem('muted',muted?'yes':'no');","automatic=false;").replace("sessionStorage.removeItem('diagnosis');","")
app=app.replace(' 下载 PDF</button>',' 下载报告</button><button id="printReport">打印 / 保存 PDF</button>').replace(' 录音</button>',' 语音输入</button>').replace('含工期与报价的 <b>PDF</b>','含工期与报价的 <b>报告</b>')
app=app.replace("if(s.status!=='interviewing')return review();","if(s.status!=='interviewing'){automatic=false;return review()}")
app=app.replace("无法连接本机服务，请检查服务后重试","处理失败，请使用新版 Chrome 或 Edge 重试").replace("case 'start':run","case 'start':automatic=false;muted=true;run")
app=app.split("api('health').then")[0]
bundle.append('(()=>{\n'+app+'\n})();')
bundle.insert(0,read('web/theme.js'))
html=read('web/index.html')
html=swap(html,'<link rel="stylesheet"','</head>','<style>'+read('web/theme.css')+''' 
.hero .startActions{justify-content:flex-start;gap:14px}
.hero .startActions #start{background:#ff6939;color:#121e35;border:1px solid #ff6939}
.hero .startActions #start:hover{background:#ff936c}
.hero .startActions #talk{margin-left:0;background:#ffffff10;color:white;border:1px solid #91a1c3}
.hero .startActions #talk:hover{background:#ffffff25}
'''+'</style>\n')
html=html.replace('</body>','<script>\n'+'\n'.join(bundle)+'\n</script></body>')
assert not re.search(r'sk-[a-zA-Z0-9_-]{20,}|C:[/\\]Users|fetch\(|<script src=',html)
out=dest/'双击使用.html'
out.write_text(html,encoding='utf8')
print(out.name,out.stat().st_size)

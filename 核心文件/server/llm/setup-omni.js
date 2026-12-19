import {createInterface} from 'node:readline/promises'
import {saveOmni,validWorkspace} from './vault.js'
if(!process.stdin.isTTY)process.exit(1)
const rl=createInterface({input:process.stdin,output:process.stdout})
const workspace=(await rl.question('北京地域业务空间 ID（仅填 ID，不填网址） > ')).trim()
rl.close()
if(!validWorkspace(workspace)){console.error('空间 ID 格式无效');process.exit(1)}
process.stdout.write('百炼 API Key（右键或 Ctrl+V 粘贴，显示字数，回车保存） > ')
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.resume()
let key=''
process.stdin.on('data',chunk=>{
  for(const ch of chunk){
    if(ch==='\x03')process.exit(1)
    if(ch==='\r'||ch==='\n'){
      try{saveOmni(workspace,key.trim());process.exit(0)}catch(e){console.error('\n'+(e.message==='格式无效'?'密钥格式不符，请复制完整 API Key。':'本机加密保存失败。'));process.exit(1)}
    }
    if(ch==='\b'||ch==='\x7f')key=key.slice(0,-1)
    else if(ch>=' '&&key.length<513)key+=ch
  }
  process.stdout.write('\r\x1b[2K已输入 '+key.length+' 个字符（内容隐藏），回车保存，Ctrl+C 取消')
})

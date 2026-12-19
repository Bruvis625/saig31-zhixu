import {saveKey} from './vault.js'
let key=''
if(!process.stdin.isTTY){console.error('请从本机终端运行');process.exit(1)}
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.resume()
process.stdout.write('DeepSeek API Key (hidden): ')
process.stdin.on('data',input=>{
  for(const ch of input){
    if(ch==='\x03')process.exit(1)
    if(ch==='\r'||ch==='\n'){
      try{saveKey(key.trim());console.log('\nSaved for this Windows user.');process.exit(0)}
      catch{console.error('\nNot saved.');process.exit(1)}
    }
    if(ch==='\b'||ch==='\x7f')key=key.slice(0,-1)
    else if(ch>=' '&&key.length<200)key+=ch
  }
})
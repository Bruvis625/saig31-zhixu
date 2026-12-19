import {mkdirSync,appendFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const dir=new URL('../logs/',import.meta.url)
mkdirSync(dir,{recursive:true,mode:0o700})
const filename='run-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid+'.log'
const out=fileURLToPath(new URL(filename,dir))
for(const stream of [process.stdout,process.stderr]){
  const write=stream.write.bind(stream)
  stream.write=function(data,...args){
    appendFileSync(out,data,{mode:0o600})
    return write(data,...args)
  }
}
process.env.SAIG_LOG='1'
console.log(new Date().toISOString()+'  知序  /  企业 AI 诊断台')
console.log('Node.js '+process.version+'  '+process.platform+' '+process.arch)
console.log('日志  logs/'+filename)
console.log('启动命令  node '+process.execArgv.filter(a=>['--disable-warning=ExperimentalWarning','--import','./server/log.js','--env-file=.env.local'].includes(a)).join(' ')+' server/main.js'+(process.argv.includes('--open')?' --open':''))

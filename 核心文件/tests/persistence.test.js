import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

test('独立 SQLite 文件跨进程恢复访谈、撤销与报告，删除和过期级联清除', {timeout:45000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'saig31-sql-'))
  const file=join(dir,'isolated.sqlite')
  let child,base
  async function stop(){
    if(child?.exitCode===null){
      const finished=once(child,'exit')
      child.stdin.end()
      await finished
    }
  }
  t.after(async()=>{await stop();rmSync(dir,{recursive:true,force:true})})
  async function start(){
    const env={...process.env}
    for(const k of Object.keys(env))if(/^(SAIG_|LLM_|NODE_TEST_CONTEXT)/.test(k))delete env[k]
    child=spawn(process.execPath,['server/main.js'],{
      cwd:new URL('../',import.meta.url),windowsHide:true,stdio:['pipe','pipe','inherit'],
      env:{...env,SAIG_DB_PATH:file,SAIG_PORT:'0',SAIG_CHECK_ONLY:'1',SAIG_NO_WARM:'1',SAIG_VOICE:'off'}
    })
    for await(const line of createInterface({input:child.stdout})){
      const address=line.match(/http:\/\/127\.0\.0\.1:\d+/)
      if(address){base=address[0];return}
    }
    assert.fail('服务启动失败')
  }
  async function request(path,body,status=200,method=body?'POST':'GET'){
    const res=await fetch(base+'/api/'+path,{method,headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)})
    const data=await res.json()
    assert.equal(res.status,status,path+' '+data.message)
    return data
  }
  await start()
  let s=await request('sessions',{cloudConsent:true})
  const path='sessions/'+s.id
  const first={revision:0,turnId:'answer-1',action:'answer',text:'我们做连锁餐饮，排班总缺人。'}
  s=await request(path+'/turn',first)
  const sample=await request('sessions',{mode:'replay',caseId:'xinghe'})
  const r=await request('sessions/'+sample.id+'/report',{confirmed:true,revision:sample.revision})
  const voice=await request('omni/review',{analysisConsent:true,rows:[{role:'user',text:'我们开了三家餐厅，排班总缺人。'}]})
  const vr=await request('sessions/'+voice.id+'/report',{confirmed:true,revision:voice.revision})
  await stop()
  const check=new DatabaseSync(file,{readOnly:true})
  assert.equal(check.prepare('SELECT count(*) n FROM sessions').get().n,3)
  assert.equal(check.prepare('SELECT count(*) n FROM reports').get().n,2)
  assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  check.close()
  await start()
  assert.deepEqual(await request(path),s)
  assert.deepEqual(await request(path+'/turn',first),s)
  await request(path+'/turn',{...first,text:'其他'},409)
  const next=await request(path+'/turn',{action:'skip',revision:s.revision,turnId:'skip'})
  assert.notEqual(next.nextField,s.nextField)
  assert.deepEqual(await request('reports/'+r.id),r)
  assert.deepEqual(await request('reports/'+vr.id),vr)
  await request('sessions/'+voice.id+'/turn',{action:'revoke',revision:voice.revision,turnId:'stop'})
  await request('reports/'+vr.id,undefined,410)
  await request('sessions/'+sample.id,undefined,200,'DELETE')
  await stop()
  const sql=new DatabaseSync(file)
  assert.equal(sql.prepare('SELECT count(*) n FROM reports').get().n,0)
  sql.prepare('UPDATE sessions SET last_active_ms=? WHERE id=?').run(Date.now()-14401000,s.id)
  sql.close()
  await start()
  await request(path,undefined,404)
  await request('sessions/'+sample.id,undefined,404)
  const revoked=await request('sessions/'+voice.id)
  assert.ok(revoked.revoked&&!revoked.cloudConsent&&!revoked.reportId)
  await request('reports/'+vr.id,undefined,410)
  await stop()
  const db=new DatabaseSync(file,{readOnly:true})
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,1)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  db.close()
})

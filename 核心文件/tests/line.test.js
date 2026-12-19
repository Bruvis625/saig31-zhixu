import {controller,state,speaker} from '../server/line.js'
import test from 'node:test'
import assert from 'node:assert/strict'
const xml='<node package="com.honor.contacts" content-desc="免提" enabled="true" checkable="true" checked="false" clickable="true" bounds="[10,20][110,120]"/>'
test('未授权、未知状态、多路通话不接听',async()=>{
  assert.equal(state(''), 'unknown')
  assert.equal(state('mCallState=2\nmCallState=1'),'unknown')
  assert.equal(speaker(xml.replace('com.honor.contacts','com.other')),null)
  assert.equal(speaker(xml.replace('checked="false"','checked="true"')),'on')
  assert.equal(speaker(xml+xml),null)
  const line=controller(async()=>{throw Error('不得操作手机')})
  await assert.rejects(line({action:'poll'}),{code:'END'})
  await assert.rejects(line({action:'arm'}),{code:'LINE'})
})
test('空闲、响铃、单次接听、免提、对方挂断后不重接',async()=>{
  let value=0
  const inputs=[]
  const line=controller(async cmd=>{
    if(cmd.startsWith('dumpsys'))return 'mCallState='+value+'\nmCallState=0'
    if(cmd.startsWith('uiautomator'))return xml
    inputs.push(cmd)
  })
  const {id}=await line({action:'arm',confirm:true})
  const poll=async()=> (await line({action:'poll',id})).state
  assert.equal(await poll(),'waiting')
  value=1
  assert.equal(await poll(),'answering')
  assert.equal(await poll(),'answering')
  value=2
  assert.equal(await poll(),'talk')
  assert.equal(await poll(),'talk')
  value=0
  assert.equal(await poll(),'ended')
  value=1
  await assert.rejects(poll(),{code:'END'})
  assert.deepEqual(inputs,['input keyevent KEYCODE_HEADSETHOOK','input tap 60 70'])
})
import {create,update} from '../server/service.js'
test('电话最多八个业务问题，另留同意及口头确认',async()=>{
  const s=await create({mode:'live',phoneLine:true})
  for(let i=0;i<10&&s.status==='interviewing';i++)
    await update(s.id,{turnId:'t'+i,action:'skip',revision:s.revision})
  assert.equal(s.askedCount,8)
  assert.equal(s.status,'review')
})

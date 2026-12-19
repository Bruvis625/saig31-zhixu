// Emulate the Android loopback mapping on a single computer.
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import assert from 'node:assert/strict'
const real=cp.execFileSync
cp.execFileSync=(bin,args,...options)=>{
  if(!/adb(?:\.exe)?$/i.test(bin))return real(bin,args,...options)
  assert.deepEqual(args.slice(0,2),['-d','reverse'])
  assert.match(args[3],/^tcp:\d+$/)
  if(args[2]==='--no-rebind')assert.equal(args[3],args[4])
  else assert.equal(args[2],'--remove')
  console.log('ADB mock',args[2])
}
syncBuiltinESMExports()

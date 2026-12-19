import assert from 'node:assert/strict'
import {negotiate,omniStatus} from '../server/llm/omni.js'
delete process.env.NODE_TEST_CONTEXT
delete process.env.SAIG_CHECK_ONLY
process.env.DASHSCOPE_API_KEY=crypto.randomUUID()
process.env.DASHSCOPE_WORKSPACE_ID='llm-placeholder'
const offer='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
const call=()=>negotiate({offer,audioConsent:true},new AbortController().signal)
let status=200
global.fetch=async(url,opt)=>{
 assert.equal(new URL(url).hostname,'llm-placeholder.cn-beijing.maas.aliyuncs.com')
 assert.equal(opt.headers.Authorization,'Bearer '+process.env.DASHSCOPE_API_KEY)
 assert.equal(opt.body,offer)
 return new Response(offer,{status})
}
assert(omniStatus(true).configured)
assert.equal((await call()).answer,offer)
for(status of [401,402,403,404,429,503])await assert.rejects(call(),{code:'OMNI_HTTP'})
process.env.DASHSCOPE_WORKSPACE_ID='invalid.host'
assert(!omniStatus(true).configured)
await assert.rejects(call(),{code:'CONFIG'})
console.log('PASS provider request contract, invalid workspace, auth, balance, permission, rate and service error simulation')

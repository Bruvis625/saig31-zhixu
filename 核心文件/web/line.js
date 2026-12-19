(()=>{
const $=id=>document.getElementById(id)
let id,run=0,ready=false,talking=false
const status=(title,msg='')=>{$('status').textContent=title;$('detail').textContent=msg}
async function api(path,body){
  const res=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true}:{})
  const b=await res.json()
  if(!res.ok)throw Error(b.message)
  return b
}
api('voice/warm',{}).catch(()=>{})
const line=(action,data={})=>api('line',{action,id,...data})
function controls(){
  $('arm').disabled=!ready||!!id||!$('agree').checked
  $('agree').disabled=$('cloud').disabled=$('check').disabled=!!id
  $('stop').disabled=!id
}
async function check(){
  ready=false
  controls()
  $('hint').textContent='正在检测手机和电脑语音服务…'
  try{
    const [h,l]=await Promise.all([api('health'),line('check')])
    ready=h.asr&&h.tts&&h.pdf&&l.state==='idle'
    if(!h.model)$('cloud').checked=false
    $('hint').textContent=['手机'+({idle:'空闲',active:'通话中',ringing:'响铃中',unknown:'状态不可读'}[l.state]),'识别'+(h.asr?'就绪':h.asrStatus||'未就绪'),'播报'+(h.tts?'就绪':'预热中'),'PDF'+(h.pdf?'就绪':'不可用'),h.model?'云端已配置':'使用本地规则'].join(' · ')
    $('cloud').parentElement.hidden=!h.model
  }catch(e){$('hint').textContent=e.message}
  controls()
}
function end(title,msg){
  run++
  if(id)line('cancel').catch(()=>{})
  id=null;talking=false
  phone.stop()
  $('agree').checked=false
  controls()
  status(title,msg)
}
function log(t){
  const p=document.createElement('p')
  p.textContent=t
  $('log').append(p)
  $('log').scrollTop=$('log').scrollHeight
}
window.callUI={
  autoLine:true,level(){},transcript:t=>log('来电人　'+t),
  update:s=>{if(s.nextQuestion)log('知序　'+s.nextQuestion)},
  status(t,d,k){if(k==='error'||k==='paused')end(t,'已停止接待，请检查手机通话状态。');else status(t,d)},
  result(r){$('report').href=r.pdfUrl;$('report').hidden=false;log(r.recommendations.map(x=>x.title).join(' · '))},
  complete:t=>end(t,'由来电方挂断，或在手机上结束通话。')
}
async function arm(){
  if(!ready||!$('agree').checked||id)return
  const n=++run
  $('arm').disabled=true
  $('report').hidden=true;$('log').replaceChildren()
  try{
    await phone.unlock()
    const token=await line('arm',{confirm:true})
    if(n!==run){line('cancel',token).catch(()=>{});return}
    id=token.id;controls()
    status('等待下一通来电','两分钟内仅接听一通。请保持页面打开。')
    while(n===run){
      await new Promise(ok=>setTimeout(ok,850))
      if(n!==run)return
      const l=await line('poll')
      if(n!==run)return
      if(l.state==='ended')return end('通话已结束','已关闭自动接听。')
      if(l.state==='answering')status('正在接听','等待手机确认接通')
      if(l.state==='talk'&&!talking){
        talking=true
        log(l.route==='unknown'?'未识别到免提键，请检查手机免提。':'请检查手机是否已切换至免提。')
        const s=await api('sessions',{mode:'live',phoneLine:true,cloudConsent:$('cloud').checked})
        if(n!==run)return
        phone.start(s,true).catch(()=>{if(n===run)end('通话失败')})
      }
    }
  }catch(e){if(n===run)end('接听已停止',e.message)}
}
$('agree').onchange=controls
$('check').onclick=check
$('arm').onclick=arm
$('stop').onclick=()=>end('已停止接待','如已接通，请在手机上挂断。')
addEventListener('pagehide',()=>end('已停止'))
check()
})()
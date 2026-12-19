(() => {
'use strict';
const $=id=>document.getElementById(id);
const screen=$('screen');
const fields={business:'主营业务',size:'企业规模',pain:'关键痛点',process:'现有流程',data:'数据来源',limits:'接入限制',goal:'试点目标',approver:'审批人',budget:'试点预算',deadline:'上线节点'};
const icons={
  phone:'M5 3h4l2 5-3 2q2 4 6 6l2-3 5 2v4q0 3-4 2C9 19 5 15 3 7Q2 3 5 3z',
  stop:'M6 6h12v12H6z',pause:'M8 4v16M16 4v16',resume:'M6 4v16l13-8z',
  repeat:'M3 10a9 9 0 1 1 1 7M3 4v6h6',edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  end:'M3 10q9-8 18 0v5h-5l-1-4q-3-1-6 0l-1 4H3z',download:'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6'
};
const icon=k=>`<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
const esc=t=>String(t??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const range=a=>a.map(n=>Number(n).toLocaleString('zh-CN')).join('–');
const api=(path,body)=>window.mobileLink.api(path,body,AbortSignal.timeout(60000));
let session,report,busy=false,paused=true,active=false,editField,chosen=0,started,noticeTimer,connecting=false,linked=false;
let wave=[],levels=[],oldTurn;
function notify(message){
  clearTimeout(noticeTimer);
  $('notice').textContent=message;
  $('notice').hidden=!message;
  if(message)noticeTimer=setTimeout(()=>$('notice').hidden=true,5000);
}
function updateButtons(){
  document.querySelectorAll('[data-api]').forEach(node=>node.disabled=!linked||busy||node.hasAttribute("data-incomplete"));
}
function errorText(e){
  return e?.name==='TimeoutError'?'等待超时，请重试。':e?.message||'请求失败，请检查电脑连接。';
}
async function run(fn){
  if(busy)return;
  if(!linked)return notify('请先连接电脑。');
  busy=true;updateButtons();notify('');
  try{await fn()}
  catch(e){
    if($('editor').open)$('editError').textContent=errorText(e);
    else notify(errorText(e));
  }finally{busy=false;updateButtons()}
}
function lost(message){
  linked=false;
  stopVoice();
  if($('editor').open)$('editor').close();
  $('linkStatus').textContent='连接中断';
  $('linkStatus').classList.remove('online');
  $('network').hidden=false;
  $('networkHint').textContent=message;
  $('retryLink').hidden=!!session;
  window.scrollTo(0,0);
  updateButtons();
}
async function connect(){
  if(connecting)return;
  connecting=true;
  $('network').hidden=true;
  $('linkStatus').textContent='正在连接电脑…';
  try{
    await window.mobileLink.connect(text=>{
      if(linked&&!window.mobileLink.connected)lost(text);
      else $('linkStatus').textContent=text;
    });
    if(!window.mobileLink.connected)throw Error('连接未建立，请确认手机和电脑使用同一 Wi-Fi。');
    linked=true;
    $('linkStatus').textContent=window.mobileLink.usb?'已连接 · USB':window.mobileLink.relayed?'已连接 · 加密中转':'已连接 · WebRTC 直连';
    $('linkStatus').classList.add('online');
    updateButtons();
  }catch(e){
    lost(errorText(e)+' 请检查网络，必要时在电脑重新生成二维码并扫码。');
  }finally{connecting=false}
}
function visual(){
  return `<div class="orb" aria-hidden="true"><div id="wave">${[14,24,50,32,62,90,55,40,65,32,16].map(h=>`<i style="height:${h}%"></i>`).join('')}</div></div>`;
}
function home(){
  screen.innerHTML=`<section class="intro">
    ${visual()}
    <p class="caption">企业 AI 转型诊断</p>
    <h1>和 AI 顾问聊聊业务</h1>
    <p>最多 10 问，找到 3 个值得试点的场景。<br>结束后可下载含工期和报价的报告。</p>
    <div class="privacy">
      <strong>语音与隐私</strong>
      <p>开始通话即同意将语音通过加密连接发送到配对电脑，转写为文字用于本次诊断。请勿透露商业秘密或个人敏感信息。</p>
      <label><input id="callCloud" type="checkbox"><span>允许将脱敏文字交给云端模型处理<br><small>可选，未勾选时使用电脑本地规则。</small></span></label>
    </div>
    <button class="primary" id="connectCall" data-api disabled>${icon('phone')} 开始通话</button>
    <button class="quiet" id="textMode" data-api disabled>改用文字诊断</button>
  </section>`;
}
async function start(voice){
  let ok=false;
  const cloudConsent=$('callCloud').checked;
  $('callCloud').disabled=true;
  try{
    if(voice){
      try{await window.phone.unlock();ok=true}
      catch{window.phone.stop()}
    }
    session=await api('sessions',{mode:'live',cloudConsent});
    started=Date.now();
    call();
    if(ok&&linked&&!document.hidden)begin(true);
    else{
      window.phone.stop();
      status(voice?'麦克风不可用':'文字访谈','请在下方输入回答，或点击继续开启语音。','paused');
    }
  }catch(e){window.phone.stop();if($('callCloud'))$('callCloud').disabled=false;throw e}
}
function call(){
  screen.innerHTML=`<section class="call">
    <div class="meta"><span id="callCount"></span><span id="clock">00:00</span><span id="engine"></span></div>
    <div class="progress"><div id="bar"></div></div>
    ${visual()}
    <meter id="callLevel" aria-label="麦克风输入音量" min="0" max="1" value="0"></meter>
    <strong id="callStatus" role="status">准备通话</strong>
    <h1 id="callQuestion"></h1><p id="callDetail"></p>
    <div class="actions">
      <button id="interruptCall" data-api>${icon('stop')}打断</button>
      <button id="pauseCall" data-api>${icon('pause')}暂停</button>
      <button id="repeatCall" data-api>${icon('repeat')}重听</button>
      <button id="finishCall" data-api>${icon('end')}挂断</button>
    </div>
    <p id="callTranscript" role="status"></p>
    <form class="row compose" id="compose">
      <input type="text" id="callText" maxlength="1500" placeholder="文字补答，输入时暂停语音" autocomplete="off" aria-label="文字补答">
      <button id="skipCall" data-api type="button">跳过</button>
      <button id="sendCall" data-api class="primary">发送</button>
    </form>
    <details><summary>访谈记录</summary><div id="callHistory"></div></details>
  </section>`;
  wave=[...$('wave').children];levels=wave.map(()=>0);
  $('callText').oninput=()=>{if(!paused)stopVoice()};
  $('compose').onsubmit=e=>{e.preventDefault();turn('answer',$('callText').value)};
  renderTurn();
  window.scrollTo(0,0);
}
function renderTurn(){
  $('callQuestion').textContent=session.nextQuestion;
  $('callCount').textContent='第 '+session.askedCount+' / 10 问';
  $('engine').textContent=session.engine;
  if(session.cloudConsent)$('engine').insertAdjacentHTML('beforeend',' <button id="revoke">撤回云端授权</button>')
  $('bar').style.width=(session.askedCount*10)+'%';
  const last=session.messages.at(-1);
  $('callTranscript').textContent=last?.role==='assistant'&&last.content!==session.nextQuestion?last.content:'';
  $('callHistory').innerHTML=session.messages.map(m=>`<p><b>${m.role==='user'?'你':'顾问'}</b>　${esc(m.content)}</p>`).join('');
}
setInterval(()=>{
  if(!$('clock'))return;
  const sec=Math.floor((Date.now()-started)/1000);
  $('clock').textContent=[Math.floor(sec/60),sec%60].map(n=>String(n).padStart(2,'0')).join(':');
},1000);
function status(text,detail='',state='listening'){
  if(!$('callStatus'))return;
  paused=['paused','error'].includes(state);
  $('screen').dataset.state=state;
  $('callStatus').textContent=text;
  $('callDetail').textContent=text==='提交未确认'?'请点继续核对进度，或输入文字补答。请勿刷新本页。':detail;
  $('pauseCall').innerHTML=paused?icon('resume')+'继续':icon('pause')+'暂停';
  if(paused)level(0);
}
function level(x){
  if(!$('callLevel'))return;
  $('callLevel').value=x;
  levels.unshift(Math.max(0,Math.min(1,x)));levels.pop();
  if(paused)levels.fill(0);
  wave.forEach((el,i)=>el.style.height=(9+levels[i]*88)+'%');
}
function stopVoice(){
  active=false;
  window.phone?.stop();
  status('已暂停','点击继续恢复语音，或直接输入回答。','paused');
}
function begin(greeting=false){
  active=true;
  status('准备通话','正在开启麦克风…','thinking');
  Promise.resolve(window.phone.start(session,greeting)).catch(()=>{if(active)stopVoice()});
}
window.callUI={
  status,level,
  transcript(t){if($('callTranscript'))$('callTranscript').textContent=t},
  update(next){
    if(!active||!linked||next.id!==session?.id||next.revision<session.revision)return;
    session=next;
    if(next.revoked)stopVoice();
    if(next.status!=='interviewing')review();
    else renderTurn();
  }
};
function turn(action,value='',field){
  const text=value.trim();
  if(action==='answer'&&!text)return notify('请先填写回答。');
  if(busy)return;
  stopVoice();
  run(async()=>{
    const revision=session.revision;
    const key=JSON.stringify([revision,action,text,field]);
    if(oldTurn?.key!==key)oldTurn={key,turnId:crypto.randomUUID()};
    try{
      session=await api('sessions/'+session.id+'/turn',{turnId:oldTurn.turnId,revision,action,text,field});
    }catch(e){
      if(e.status!==409)throw e;
      session=await api('sessions/'+session.id);
      notify('已同步电脑最新记录，请核对后继续。');
    }
    oldTurn=null;
    $('editor').close();report=null;
    if(session.status!=='interviewing')return review();
    $('callText').value='';
    renderTurn();
    status('文字访谈','点击继续恢复语音，或直接输入下一题。','paused');
  });
}
function review(){
  stopVoice();
  const valid=k=>session.profile[k].state==='known'&&session.profile[k].value.trim().length>=2
  const complete=valid('business')&&(valid('pain')||valid('goal'))
  screen.innerHTML=`<section>
    <p class="caption">访谈结束 · 已问 ${session.askedCount} 题</p>
    <h1>核对企业画像</h1>
    <p>${complete?'点击修改，缺少的信息将标为待确认。':'请补充主营业务和一个具体痛点或试点目标。'}</p>
    ${session.cloudConsent?'<button id="revoke">撤回云端授权</button>':''}
    <div class="profile">${Object.entries(fields).map(([key,label])=>`<button data-edit="${key}"><small>${label}</small><span>${esc(session.profile[key]?.value||'待确认')}</span>${icon('edit')}</button>`).join('')}</div>
    <button class="primary" id="confirm" data-api ${complete?"":"data-incomplete"}>确认生成报告</button>
  </section>`;
  window.scrollTo(0,0);updateButtons();
}
function edit(key){
  editField=key;$('editLabel').textContent='修改'+fields[key];
  $('editText').value=session.profile[key]?.value||'';
  $('editError').textContent='';
  $('editor').showModal();
}
$('editForm').onsubmit=e=>{e.preventDefault();turn('edit',$('editText').value,editField)};
$('cancelEdit').onclick=()=>$('editor').close();

async function generate(){
  report=await api('sessions/'+session.id+'/report',{confirmed:true,revision:session.revision});
  chosen=0;showReport();
}
function showReport(quote=false){
  const item=report.recommendations[chosen];
  const q=item.quote;
  const refs=Object.entries(session.profile).filter(([k,f])=>f.sourceTurnIds?.some(id=>item.sourceTurnIds.includes(id))).map(([k,f])=>fields[k]+' · '+f.value);
  const facts={输入:item.inputs,执行步骤:item.steps.join(' → '),输出示例:item.outputExample,责任人:item.owner,人工复核:item.review,异常处理:item.exceptions,前置条件:item.dependencies,验收标准:item.acceptance};
  screen.innerHTML=`<section class="report">
    <p class="caption">${esc(report.company)}${report.fictional?' · 虚构案例':''}</p>
    <h1>AI 转型诊断报告</h1>
    <details><summary>企业现状与约束</summary><p>${esc(report.summary)}</p><p>${esc(report.constraints.join('、'))}</p>${report.unknowns.length?'<p>待确认 · '+esc(report.unknowns.join('、'))+'</p>':''}</details>
    <div class="row"><button id="backProfile">修改画像</button><button id="download" data-api class="primary">${icon('download')} 下载 PDF</button></div>
    <nav>${report.recommendations.map((a,i)=>`<button data-rec="${i}" aria-pressed="${i===chosen}"><span>0${i+1}</span><span>${esc(a.title)}<small>${range(a.quote.duration)} 工作日 · ¥${range(a.quote.fee)}</small></span></button>`).join('')}</nav>
    <div class="tabs row"><button id="recommendTab" aria-pressed="${!quote}">方案详情</button><button id="quoteTab" aria-pressed="${quote}">报价明细</button></div>
    <article><h2>${esc(item.title)}</h2>
    ${quote?`<table><thead><tr><th>工作包</th><th>内容</th><th>人天</th></tr></thead>
      <tbody>${q.tasks.map(t=>`<tr><td>${esc(t.name)}</td><td>${esc(t.scope)}</td><td>${range(t.days)}</td></tr>`).join('')}</tbody></table>
      <strong>${range(q.days)} 人天 × ¥${range(q.rate)} / 人天<br>报价 ¥${range(q.fee)}</strong>
      <p>工期 ${range(q.duration)} 个工作日，含客户确认 ${q.waitDays} 个工作日。</p>
      <p>日费为比赛虚构团队内部假设。按一人串行、资料齐备估算。各项独立报价，共用接入工作可复用。</p>
      <p>不含 · ${esc(q.exclusions.join('、'))}</p><small>${esc(report.pricingVersion)}</small>`:
      `<p>${esc(item.rankReason)}</p><dl>${Object.entries(facts).map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <details><summary>访谈依据</summary><p>${esc(refs.join('。')||'待确认')}</p></details>`}
    </article>
  </section>`;
  updateButtons();
}
async function pdf(){
  const b=$('download'),label=b.innerHTML;
  b.textContent='生成中…';
  try{
    const file=await api(report.pdfUrl.replace(/^\/api\//,''));
    if(!(file instanceof Blob)||await file.slice(0,5).text()!=='%PDF-')throw Error('PDF 生成失败，请重试。');
    const a=document.createElement('a');a.href=URL.createObjectURL(file);
    a.download=report.company+'-AI诊断-v'+report.revision+'.pdf';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),90000);
    notify('PDF 已生成，请在浏览器下载列表中查看。');
  }finally{b.innerHTML=label}
}
async function resume(){
  try{
    await window.phone.unlock();
    session=await api('sessions/'+session.id);
    if(session.status!=='interviewing')return review();
    renderTurn();
    if(!document.hidden&&linked)begin();else stopVoice();
  }catch(e){
    stopVoice();
    status('暂未恢复','请核对麦克风权限和网络连接，或改用文字。','error');
  }
}
$('retryLink').onclick=connect;
screen.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||busy)return;
  if(b.dataset.edit)return edit(b.dataset.edit);
  if(b.dataset.rec!=null){chosen=Number(b.dataset.rec);return showReport($('quoteTab').getAttribute('aria-pressed')==='true')}
  switch(b.id){
    case 'connectCall':run(()=>start(true));break;
    case 'textMode':run(()=>start(false));break;
    case 'pauseCall':if(paused)run(resume);else window.phone.pause();break;
    case 'repeatCall':if(paused)run(resume);else window.phone.repeat();break;
    case 'interruptCall':if(active&&!paused)window.phone.interrupt();else notify('点击继续后即可使用语音。');break;
    case 'skipCall':turn('skip');break;
    case 'revoke':turn('revoke');break;
    case 'finishCall':turn('finish');break;
    case 'confirm':run(generate).then(()=>{if(report)window.scrollTo(0,0)});break;
    case 'backProfile':review();break;
    case 'recommendTab':showReport();break;
    case 'quoteTab':showReport(true);break;
    case 'download':run(pdf);break;
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&(active||busy))stopVoice();
});
window.addEventListener('pagehide',stopVoice);
home();connect();
})();

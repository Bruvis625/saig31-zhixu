const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
let listener,reading,automatic=false,approved=false
function endVoice(){automatic=false;cancelAudio()}
function cancelAudio(){
  const old=listener
  listener=null
  old?.abort()
  if(reading){reading=null;window.speechSynthesis?.cancel()}
  if($('#voice'))$('#voice').textContent=''
  if($('#mic'))$('#mic').textContent='语音输入'
}
function speechFail(){
  endVoice()
  notify('浏览器语音不可用，请继续打字，或使用系统输入法听写。')
}
function authorize(){
  if(!Recognition){speechFail();return false}
  if(!approved)approved=confirm('浏览器语音识别可能会将音频发送给浏览器服务商。请先取得受访者同意，勿透露敏感信息。是否继续？')
  return approved
}
function play(){
  if(reading)return endVoice()
  cancelAudio()
  if(!window.speechSynthesis)return speechFail()
  const item=r?.recommendations[selected]
  const u=reading=new SpeechSynthesisUtterance(item?item.title+'。'+item.rankReason:s.nextQuestion)
  u.lang='zh-CN'
  if($('#voice'))$('#voice').textContent='正在播报'
  u.onend=()=>{
    if(reading!==u)return
    reading=null
    if($('#voice'))$('#voice').textContent=''
    if(automatic&&$('#answer'))mic()
  }
  u.onerror=()=>{if(reading===u)speechFail()}
  speechSynthesis.speak(u)
}
function mic(){
  if(listener)return endVoice()
  if(!authorize())return
  cancelAudio()
  const current=listener=new Recognition()
  current.lang='zh-CN'
  current.onresult=e=>{
    if(listener!==current)return
    const text=e.results[0][0].transcript.trim()
    cancelAudio()
    if(!text)return speechFail()
    if(automatic)turn('answer',text)
    else {$('#answer').value+=text;$('#answer').focus()}
  }
  current.onerror=current.onend=()=>{if(listener===current)speechFail()}
  $('#mic').textContent='停止听写'
  $('#voice').textContent='正在聆听'
  try{current.start()}catch{speechFail()}
}
function download(){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([printable(r)],{type:'text/html;charset=utf-8'}))
  a.download='知序-企业诊断报告-v'+r.revision+'.html'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function printReport(){
  const frame=document.createElement('iframe')
  frame.style='position:fixed;left:-2000px;width:800px;height:1100px;border:none'
  frame.onload=()=>{frame.contentWindow.print();setTimeout(()=>frame.remove(),60000)}
  frame.srcdoc=printable(r)
  document.body.append(frame)
}
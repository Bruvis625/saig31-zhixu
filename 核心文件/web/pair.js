(()=>{
  const $=id=>document.getElementById(id)
  const {peer,wire,local}=window.rtcTools
  let pair,conn,run=0,timeout
  function status(title,detail){
    $('status').textContent=title
    $('detail').textContent=detail
  }
  async function admin(data){
    const r=await fetch('/api/pair',{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}})
    const b=await r.json()
    if(!r.ok)throw Error(b.message)
    return b
  }
  function clearLink(){
    $('qr').hidden=$('url').hidden=true
    $('qr').removeAttribute('src')
    $('url').removeAttribute('href')
    $('ring').hidden=false
  }
  function closeRemote(){
    if(pair){
      const id=pair.id
      pair=null
      return fetch('/api/pair',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'close',id})}).catch(()=>{})
    }
  }
  function stop(title='已结束连接',detail='重新生成后可接待下一位受访者。'){
    run++
    clearTimeout(timeout)
    conn?.close()
    conn=null
    closeRemote()
    clearLink()
    $('usb').disabled=$('startPair').disabled=$('preview').disabled=false
    $('close').hidden=true
    status(title,detail)
  }
  function serve(channel){
    const sessions=new Set(),reports=new Set()
    let requests=0,busy=0
    const send=wire(channel,async(h,data)=>{
      const {id,path,post}=h
      if(++requests>450||busy>=5)return channel.close()
      busy++
      try{
        if(typeof path!=='string'||!/^[a-zA-Z0-9./-]{1,120}$/.test(path)||path.includes('..'))throw Error()
        const audio=path==='voice/asr'
        const body=audio?new FormData():JSON.parse(await data.text())
        const session=path.match(/^sessions\/([\w-]+)(?:\/(turn|report))?$/)
        const report=path.match(/^reports\/([\w-]+)(\.pdf)?$/)
        const allowed=(!post&&path==='health')||
          (post&&path==='sessions'&&sessions.size<4&&body?.mode==='live')||
          (session&&sessions.has(session[1])&&Boolean(session[2])===post)||
          (report&&!post&&reports.has(report[1]))||
          (post&&sessions.size&&(audio||path==='voice/tts'))
        if(!allowed)throw Error()
        if(audio)body.append('audio',data,'voice.webm')
        const response=await fetch('/api/'+path,post?{method:'POST',body:audio?body:JSON.stringify(body)}:{})
        const binary=response.ok&&(path==='voice/tts'||!!report?.[2])
        const result=binary?await response.blob():await response.json()
        if(response.ok){
          if(path==='sessions')sessions.add(result.id)
          if(session?.[2]==='report')reports.add(result.id)
          if(session?.[2]==='turn')status('手机已连接',result.status==='interviewing'?'访谈进行中 · 已问 '+result.askedCount+' / 10 题':'手机正在核对画像')
          if(session?.[2]==='report')status('诊断报告已生成','请在手机上下载 PDF 后再结束连接。')
          if(report?.[2])status('正在向手机发送报告','确认手机完成下载后，可结束连接。')
        }
        await send({id,ok:response.ok,status:response.status,binary},result)
      }catch{await send({id,ok:false,status:403},{message:'请求无效或电脑服务不可用'})}
      finally{busy--}
    })
  }
  async function start(mode){
    const n=++run
    $('preview').disabled=$('usb').disabled=$('startPair').disabled=true
    status('准备连接…',mode==='usb'?'正在检查 USB 连接…':mode==='preview'?'仅在本机测试，不开启公网地址。':'首次创建临时地址可能需要约半分钟。')
    try{
      window.useStun=mode==='qr'
      const pc=conn=peer()
      const channel=pc.createDataChannel('zhixu',{ordered:true})
      let opened=false,relayed=false
      channel.onopen=()=>{
        opened=true
        if(n!==run)return pc.close()
        clearTimeout(timeout)
        clearLink()
        serve(channel)
        // Keep static assets available briefly while the phone receives the last handshake.
        setTimeout(()=>{if(n===run)closeRemote()},3000)
        status('手机已连接 · WebRTC 直连','请在手机上开始诊断，保持电脑页面打开。')
        timeout=setTimeout(()=>{if(n===run)stop('连接已到期')},60*60*1000)
      }
      channel.onclose=()=>{if(n===run&&opened)stop('手机已离开')}
      pc.onconnectionstatechange=()=>{
        if(opened&&n===run&&['failed','disconnected'].includes(pc.connectionState))stop('未能保持直连','请检查同一 Wi-Fi 下设备是否能互访，再重新扫码。')
      }
      const offer=await local(pc,await pc.createOffer())
      if(n!==run)return
      const info=await admin({action:'open',offer,mode})
      if(n!==run){admin({action:'close',id:info.id}).catch(()=>{});return}
      pair=info
      $('close').hidden=false
      if(mode==='preview'){
        $('url').href=info.link
        $('url').hidden=false
        status('本机试用','在电脑上通过下方链接体验手机流程。')
      }else{
        $('ring').hidden=true
        $('qr').src=info.qr
        $('qr').hidden=false
        status(mode==='usb'?'请用已连接的安卓手机扫码':'请用手机扫码','五分钟内有效，请勿转发或截屏。')
      }
      timeout=setTimeout(()=>{if(n===run)stop('二维码已过期')},300000)
      while(n===run){
        const {answer}=await admin({action:'poll',id:info.id})
        if(n!==run)return
        if(answer){
          clearLink()
          status('已扫码','正在建立加密直连…')
          clearTimeout(timeout)
          timeout=setTimeout(()=>{if(n===run)stop('连接超时','请检查两端 Wi-Fi 和代理设置后重试。')},22000)
          if(answer.type!=='usb')await pc.setRemoteDescription(answer)
          while(n===run&&!opened){
            await new Promise(r=>setTimeout(r,1200))
            if(n!==run||opened)break
            const state=await admin({action:'poll',id:info.id})
            if(state.relayed){
              if(!relayed){
                clearTimeout(timeout)
                relayed=true
                pc.close()
                status(mode==='usb'?'手机已连接 · USB':'手机已连接 · 加密中转','请保持本页打开，手机完成下载后点击结束连接。')
              }
              if(Date.now()-state.last>90000)stop('手机已离开')
            }
          }
          break
        }
        await new Promise(r=>setTimeout(r,600))
      }
    }catch(e){if(n===run)stop('未能开启连接',e.message)}
  }
  $('startPair').onclick=()=>start('qr')
  $('usb').onclick=()=>start('usb')
  $('preview').onclick=()=>start('preview')
  $('close').onclick=()=>stop()
  addEventListener('pagehide',()=>stop())
  async function check(){
    try{
      const h=await fetch('/api/health').then(r=>r.json())
      $('devices').textContent='语音识别'+(h.asr?'就绪':h.asrStatus||'未就绪')+' · 语音合成'+(h.tts?'就绪':'未就绪')+' · PDF '+(h.pdf?'就绪':'未就绪')
      if(!h.asr||!h.tts)setTimeout(check,7000)
    }catch{$('devices').textContent='请检查电脑上的诊断服务。'}
  }
  check()
})()
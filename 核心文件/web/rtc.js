// One ordered WebRTC channel, with bounded frames and backpressure for WAV and PDF.
(()=>{
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function local(pc,desc){
    await pc.setLocalDescription(desc)
    for(let i=0;i<80 && pc.iceGatheringState!=='complete';i++)await wait(50)
    const out=pc.localDescription.toJSON()
    if(location.hostname==='127.0.0.1'&&!window.useStun)
      out.sdp=out.sdp.replace(/(a=candidate:[^\r\n]+? )[^ ]+\.local /g,(_,prefix)=>prefix+'127.0.0.1 ')
    return out
  }
  function peer(){
    return new RTCPeerConnection({iceServers:location.hostname==='127.0.0.1'&&!window.useStun?[]:[{urls:'stun:stun.cloudflare.com:3478'}]})
  }
  function wire(channel,receive){
    let out=Promise.resolve(),head,bytes=[],size=0
    channel.binaryType='arraybuffer'
    channel.onmessage=e=>{
      try{
        if(typeof e.data==='string'){
          if(head||e.data.length>4000)throw Error()
          const h=JSON.parse(e.data)
          if(!Number.isInteger(h.bytes)||h.bytes<0||h.bytes>16*1024*1024||typeof h.id!=='string')throw Error()
          head=h
        }else{
          if(!head||!e.data.byteLength||size+e.data.byteLength>head.bytes)throw Error()
          bytes.push(e.data);size+=e.data.byteLength
        }
        if(size===head.bytes){
          const h=head,data=new Blob(bytes,{type:h.mime||'application/json'})
          bytes=[];size=0;head=null
          receive(h,data)
        }
      }catch{channel.close()}
    }
    return (meta,body)=>{
      out=out.then(async()=>{
        const blob=body instanceof Blob?body:new Blob([JSON.stringify(body??null)],{type:'application/json'})
        if(blob.size>16*1024*1024)throw Error('数据过大')
        const buf=await blob.arrayBuffer()
        channel.send(JSON.stringify({...meta,bytes:buf.byteLength,mime:blob.type}))
        for(let i=0;i<buf.byteLength;i+=12288){
          while(channel.bufferedAmount>262144&&channel.readyState==='open')await wait(15)
          channel.send(buf.slice(i,i+12288))
        }
      }).catch(()=>channel.close())
      return out
    }
  }
  window.rtcTools={local,wire,peer}
  if(!document.querySelector('script[src$="mobile.js"]'))return
  let pc,send,callback,ticket,relayKey,ping
  let [secret,keyText]=location.hash.slice(1).split('.')
  history.replaceState(null,'',location.pathname)
  const pending=new Map()
  const api=async(path,body,signal)=>{
    if(!link.connected)throw Error('手机连接已断开')
    if(link.relayed)return viaRelay(path,body,signal)
    const id=crypto.randomUUID(),form=body instanceof FormData
    return new Promise((resolve,reject)=>{
      const close=()=>{clearTimeout(timer);pending.delete(id);signal?.removeEventListener('abort',cancel)}
      const cancel=()=>{close();reject(signal?.reason||Error('请求已取消'))}
      const timer=setTimeout(()=>{close();reject(Error('电脑响应超时，请检查连接'))},60000)
      pending.set(id,{resolve,reject,close})
      if(signal?.aborted)return cancel()
      signal?.addEventListener('abort',cancel,{once:true})
      send({id,path,post:body!==undefined&&body!==null},form?body.get('audio'):body)
    })
  }
  async function viaRelay(path,body,signal){
    const enc=new TextEncoder(),dec=new TextDecoder()
    const post=body!==undefined&&body!==null
    const content=body instanceof FormData?body.get('audio'):JSON.stringify(body??null)
    const bytes=await new Blob([JSON.stringify({path,post})+'\n',content]).arrayBuffer()
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('request')},relayKey,bytes)
    const res=await fetch('/relay',{method:'POST',headers:{Authorization:'Bearer '+ticket},
      body:new Blob([iv,payload]),signal:signal||AbortSignal.timeout(55000)})
    if(!res.ok){if(res.status===410)disconnect();throw Object.assign(Error('加密中转连接不可用'),{status:res.status})}
    const raw=new Uint8Array(await res.arrayBuffer())
    const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:iv},relayKey,raw.slice(12)))
    const start=plain.indexOf(10)
    const {mime,status}=JSON.parse(dec.decode(plain.slice(0,start)))
    const data=plain.slice(start+1)
    if(mime!=='application/json')return new Blob([data],{type:mime})
    const out=JSON.parse(dec.decode(data))
    if(status>=400)throw Object.assign(Error(out.message||'请求失败'),{status,code:out.code})
    return out
  }
  function disconnect(){
    clearInterval(ping)
    if(!link.connected)return
    link.connected=false
    window.phone?.stop()
    for(const item of pending.values()){item.close();item.reject(Error('通话连接已断开'))}
    callback?.('连接已断开，请在电脑重新生成二维码')
  }
  async function signal(body){
    const r=await fetch('/signal',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)})
    if(!r.ok)throw Error('二维码失效或已经使用，请在电脑重新生成')
    return r.json()
  }
  async function connect(status){
    callback=status
    if(link.connected)return
    if(!secret)throw Error('请扫描电脑上新生成的二维码')
    pc?.close()
    status('正在与电脑配对…')
    const offer=await signal({type:'offer'})
    if(offer.type==='usb'){
      ticket=offer.ticket
      secret=''
      link.usb=true
      return startRelay(status)
    }
    const conn=pc=peer()
    const ready=new Promise(resolve=>{
      conn.ondatachannel=({channel})=>{
        if(conn!==pc)return channel.close()
        const open=()=>{
          if(conn!==pc||link.connected)return
          send=wire(channel,async(h,data)=>{
            const call=pending.get(h.id)
            if(!call)return
            call.close()
            try{
              const out=h.binary?data:JSON.parse(await data.text())
              if(!h.ok)throw Object.assign(Error(out.message||'操作失败'),{code:out.code,status:h.status})
              call.resolve(out)
            }catch(e){call.reject(e)}
          })
          link.connected=true
          channel.onclose=()=>{if(pc===conn)disconnect()}
          resolve(true)
        }
        channel.onopen=open
        if(channel.readyState==='open')open()
      }
    })
    conn.onconnectionstatechange=()=>{
      if(conn===pc&&['closed','failed','disconnected'].includes(conn.connectionState)){disconnect();conn.close()}
    }
    await conn.setRemoteDescription(offer)
    status('正在建立加密直连…')
    const response=await signal(await local(conn,await conn.createAnswer()))
    ticket=response.ticket
    secret=''
    if(!await Promise.race([ready,wait(7500).then(()=>false)])&&!link.connected){
      pc=null
      conn.close()
      return startRelay(status)
    }
  }
  async function startRelay(status){
      status(link.usb?'正在连接 USB…':'正在连接加密中转…')
      const key=Uint8Array.from(atob(keyText.replace(/-/g,'+').replace(/_/g,'/')+'='),ch=>ch.charCodeAt(0))
      relayKey=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt'])
      link.relayed=true
      await viaRelay('health',null,AbortSignal.timeout(12000))
      link.connected=true
      ping=setInterval(()=>viaRelay('health',null,AbortSignal.timeout(7000)).catch(disconnect),15000)
  }
  const link=window.mobileLink={connect,api,connected:false}
  addEventListener('pagehide',()=>pc?.close())
})()
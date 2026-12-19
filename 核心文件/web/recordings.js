// Same-origin browser storage. Each pause closes one independently playable clip.
window.callRecordings=(()=>{
  let opening
  function open(){
    if(!opening)opening=new Promise((resolve,reject)=>{
      const request=indexedDB.open('zhixu-calls',1)
      request.onupgradeneeded=()=>{
        request.result.createObjectStore('clips',{keyPath:'id'})
        request.result.createObjectStore('audio')
      }
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    }).catch(error=>{opening=null;throw error})
    return opening
  }
  async function run(stores,mode,action){
    const db=await open()
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,mode)
      tx.onabort=()=>reject(tx.error)
      const result=action(tx)
      tx.oncomplete=()=>resolve(result?.result)
    })
  }
  const range=id=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])
  const save=(meta,index,data)=>run(['audio','clips'],'readwrite',tx=>{
    tx.objectStore('audio').put(data,[meta.id,index])
    tx.objectStore('clips').put(meta)
  })
  const remove=id=>run(['audio','clips'],'readwrite',tx=>{
    tx.objectStore('audio').delete(range(id))
    tx.objectStore('clips').delete(id)
  })
  const list=()=>run(['clips'],'readonly',tx=>tx.objectStore('clips').getAll())
  async function load(clip){
    const parts=await run(['audio'],'readonly',tx=>tx.objectStore('audio').getAll(range(clip.id)))
    if(!parts.length)throw Error('录音已删除')
    return new Blob(parts,{type:clip.type})
  }
  const urls=new Set()
  function clear(){
    for(const u of urls)URL.revokeObjectURL(u)
    urls.clear()
    document.querySelectorAll('.recordings audio').forEach(a=>a.pause())
  }
  async function show(host){
    clear()
    if(!host)return
    let clips
    try{clips=await list()}catch{return}
    if(!host.isConnected||!clips.length)return
    const panel=document.createElement('details')
    panel.className='recordings'
    panel.innerHTML='<summary>通话录音</summary><p>仅保存在当前浏览器和本站点。暂停后续接会分段保存。清理网站数据或更换端口后可能无法访问，请及时下载。</p>'
    host.append(panel)
    for(const clip of clips.sort((a,b)=>b.at-a.at)){
      const row=document.createElement('div')
      row.innerHTML='<span></span><button type="button">回听</button><button type="button">下载</button><button type="button">删除</button>'
      row.firstChild.textContent=new Date(clip.at).toLocaleString('zh-CN',{hour12:false})+' · '+Math.max(1,Math.round(clip.ms/1000))+' 秒'
      panel.append(row)
      const [play,download,del]=row.querySelectorAll('button')
      let url,audio
      async function file(){
        if(!url){
          const blob=await load(clip)
          if(!row.isConnected)throw Error()
          if(!url){url=URL.createObjectURL(blob);urls.add(url)}
        }
        return url
      }
      play.onclick=async()=>{
        try{
          if(!audio){
            const src=await file()
            audio=document.createElement('audio');audio.controls=true;audio.src=src
            row.append(audio)
          }
          if(audio.paused){
            panel.querySelectorAll('audio').forEach(a=>a.pause())
            audio.onpause=()=>play.textContent='回听'
            audio.onplay=()=>play.textContent='暂停'
            await audio.play()
          }else audio.pause()
        }catch{play.textContent='播放失败'}
      }
      download.onclick=async()=>{
        try{
          const link=document.createElement('a')
          link.href=await file();link.download='知序通话-'+clip.at+(clip.type.includes('mp4')?'.m4a':'.webm')
          link.click()
        }catch{download.textContent='下载失败'}
      }
      del.onclick=async()=>{
        if(!confirm('删除这段本机录音？删除后无法恢复。'))return
        try{
          await remove(clip.id);audio?.pause()
          if(url){URL.revokeObjectURL(url);urls.delete(url)}
          row.remove()
          if(!panel.querySelector('button'))panel.remove()
        }catch{del.textContent='删除失败'}
      }
    }
  }
  return {save,remove,show,clear}
})()

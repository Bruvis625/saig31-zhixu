;(()=>{
 const root=document.documentElement, key='zhixu-theme', system=matchMedia('(prefers-color-scheme: dark)')
 const preference=()=>{try{return localStorage.getItem(key)}catch{return null}}
 const resolve=()=>preference() || (system.matches?'dark':'light')
 let button
 function apply(mode){
   const dark=mode==='dark'
   root.dataset.theme=dark?'dark':'light'
   document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#101928':'#f4f6fa')
   if(!button)return
   const target=dark?'浅色':'深色'
   button.title='切换至'+target+'主题'
   button.setAttribute('aria-label',button.title)
   button.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(dark?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>':'<path d="M21 13a9 9 0 1 1-10-10 7.5 7.5 0 0 0 10 10Z"/>')+'</svg><span>'+target+'</span>'
 }
 apply(resolve())
 function mount(){
   button=document.createElement('button')
   button.id='themeToggle';button.type='button'
   button.onclick=()=>{
     const mode=root.dataset.theme==='dark'?'light':'dark'
     try{localStorage.setItem(key,mode)}catch{}
     apply(mode)
   }
   const header=document.querySelector('header .wrap,header:not(:has(.wrap))')
   if(header)header.append(button)
   else document.querySelector('main').prepend(button)
   apply(root.dataset.theme)
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true})
 else mount()
 system.addEventListener('change',()=>{if(!preference())apply(resolve())})
 window.addEventListener('storage',e=>{if(e.key===key||!e.key)apply(resolve())})
 window.addEventListener('pageshow',e=>{if(e.persisted)apply(resolve())})
})()

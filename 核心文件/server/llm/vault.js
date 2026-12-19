import {spawnSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const path=fileURLToPath(new URL('../../.deepseek.dpapi', import.meta.url))
function protect(value,save){
  if(process.platform!=='win32')throw Error('需要 Windows')
  const script='$ErrorActionPreference="Stop"; [void][Reflection.Assembly]::LoadWithPartialName("System.Security"); $data=[Console]::ReadLine(); '+(save?
    '[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($data),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))':
    '[Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($data),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))')
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,input:value+'\n',encoding:'utf8',timeout:8000})
  if(r.status!==0||!r.stdout?.trim())throw Error('本机加密存储不可用')
  return r.stdout.trim()
}
export function saveKey(value){
  if(!/^sk-[a-zA-Z0-9_-]{20,160}$/.test(value))throw Error('格式无效')
  const encrypted=protect(value,true)
  if(protect(encrypted,false)!==value)throw Error('本机加密验证失败')
  writeFileSync(path,encrypted,{mode:0o600})
}
export function loadKey(){
  if(!existsSync(path))return ''
  try{return protect(readFileSync(path,'utf8'),false)}catch{return ''}
}
const omniPath=fileURLToPath(new URL('../../.qwen.dpapi',import.meta.url))
export function saveOmni(workspace,key){
  if(!validWorkspace(workspace)||!/^sk-[a-zA-Z0-9_.-]{16,512}$/.test(key))throw Error('格式无效')
  const value=JSON.stringify({workspace,key}),cipher=protect(value,true)
  if(protect(cipher,false)!==value)throw Error('加密验证失败')
  writeFileSync(omniPath,cipher,{mode:0o600})
}
export const validWorkspace=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9-]{1,62}$/i.test(value)
export function loadOmni(){
  if(process.env.SAIG_CHECK_ONLY==='1'||process.env.NODE_TEST_CONTEXT)return {}
  if(process.env.DASHSCOPE_API_KEY)return {key:process.env.DASHSCOPE_API_KEY,workspace:process.env.DASHSCOPE_WORKSPACE_ID}
  try{return JSON.parse(protect(readFileSync(omniPath,'utf8'),false))}catch{return {}}
}

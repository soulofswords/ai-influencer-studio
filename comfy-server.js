const {spawn}=require('node:child_process')
const {existsSync}=require('node:fs')
const path=require('node:path')
const {setTimeout:sleep}=require('node:timers/promises')
const folder='F:\\AI\\ComfyUI_windows_portable'
const launcher='run_nvidia_gpu_fast_fp16_accumulation.bat'
let pending,child

async function probe(base){
  try{
    const r=await fetch(base+'/system_stats',{signal:AbortSignal.timeout(2000)})
    const data=await r.json()
    if(r.ok && data.system && Array.isArray(data.devices)) return data
    throw Error('This URL is already in use by another service.')
  }catch(e){
    if(e.cause?.code==='ECONNREFUSED')return null
    throw Error('Cannot verify ComfyUI at '+base+'. '+e.message)
  }
}

async function start(){
  if(!existsSync(path.join(folder,launcher))) throw Error('Missing '+launcher)
  let failure
  if(!child){
    child=spawn(process.env.ComSpec||'cmd.exe',['/d','/c',launcher],{
      cwd:folder,windowsHide:true,detached:true,stdio:'ignore'
    })
    child.once('error',e=>{failure=e;child=null})
    child.once('exit',()=>{child=null})
    child.unref()
  }
  const deadline=Date.now()+180000
  while(Date.now()<deadline){
    await sleep(1500)
    if(failure) throw failure
    const info=await probe('http://127.0.0.1:8188')
    if(info)return info
    if(!child)break
  }
  throw Error('ComfyUI did not become ready. Check ComfyUI\\user\\comfyui.log.')
}

async function ensure(address='http://127.0.0.1:8188'){
  const url=new URL(address)
  if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('Use a local ComfyUI URL.')
  const info=await probe(url.origin)
  if(info)return info
  if(url.port!=='8188')throw Error('The selected batch file starts on port 8188. Check the saved URL.')
  if(!pending)pending=start().finally(()=>{pending=null})
  return pending
}
module.exports={ensure,launcher}

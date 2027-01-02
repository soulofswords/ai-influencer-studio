const fs=require('node:fs'),path=require('node:path')
const crypto=require('node:crypto')
const run=require('node:util').promisify(require('node:child_process').execFile)
const sleep=require('node:timers/promises').setTimeout
const server=require('./comfy-server')
function workflow(name,prompt,seed){
  const graph=JSON.parse(fs.readFileSync(path.join(__dirname,'workflows/Naira-H3-RelayVSR.api.json'),'utf8'))
  graph['9'].inputs.image=name
  graph['14'].inputs.prompt+=' '+(prompt||'')
  graph['16'].inputs.seed=seed
  return graph
}
async function verify(file){
  const {stdout}=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,duration,nb_frames','-of','json',file],{windowsHide:true})
  const v=JSON.parse(stdout).streams?.[0]
  if(!v||!(v.width>=1080&&v.height>=1920&&Number(v.nb_frames)>1&&Number(v.duration)>0))
    throw Error('Video failed the vertical 1080p check. Inspect the ComfyUI output.')
  return v
}
async function render(base,file,text,dir,update){
  if(!file||!/\.(png|webp|jpe?g)$/i.test(file)||!fs.existsSync(file))throw Error('Attach a finished image as the first frame.')
  await server.ensure(base)
  base=new URL(base).origin
  async function request(route,opts={}){
    const res=await fetch(base+route,{signal:AbortSignal.timeout(90000),...opts})
    if(!res.ok)throw Error((await res.text()).slice(0,500))
    return res
  }
  const body=new FormData()
  body.append('image',new Blob([fs.readFileSync(file)]),'naira-keyframe-'+crypto.randomUUID()+path.extname(file))
  const input=await (await request('/upload/image',{method:'POST',body})).json()
  const prompt=workflow(input.name,text,crypto.randomInt(2**32))
  const job=await (await request('/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})})).json()
  const id=job.prompt_id
  if(!id) throw Error('No ComfyUI job ID returned.')
  update('MiniMax H3 → RelayVSR · 1080 × 1920 · '+id)
  for(let i=0;i<1440;i++){
    await sleep(5000)
    const entry=(await (await request('/history/'+id)).json())[id]
    if(!entry)continue
    const err=entry.status?.messages?.find(m=>m[0]==='execution_error')?.[1]
    if(err)throw Error(err.node_type+' · '+err.exception_message)
    const data=entry.outputs?.['28']||{}
    const output=[...data.images||[],...data.gifs||[],...data.videos||[]].find(x=>x.type==='output'&&/\.mp4$/i.test(x.filename))
    if(!output)throw Error('No MP4 produced. Check job '+id)
    const result=await request('/view?'+new URLSearchParams({filename:output.filename,type:'output',subfolder:output.subfolder||''}))
    const dest=path.join(dir,Date.now()+'_H3_Relay.mp4')
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(dest+'.part',Buffer.from(await result.arrayBuffer()))
    const stats=await verify(dest+'.part')
    fs.renameSync(dest+'.part',dest)
    return {ok:true,file:dest,stats}
  }
  throw Error('Check ComfyUI history for '+id+' before retrying.')
}
module.exports={render,verify,workflow}

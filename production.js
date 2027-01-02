const fs = require('node:fs'), path = require('node:path')
const { randomInt, randomUUID } = require('node:crypto')
const { setTimeout: sleep } = require('node:timers/promises')

function wardrobe(files, cfg) {
  const ids = files.map(f => f.path.toLowerCase())
  const used = new Set(cfg.wornPaths ?? (cfg.usedOutfits || []).map(n=>ids[n-1]).filter(Boolean))
  const remaining = files.filter((_,i)=>!used.has(ids[i]))
  const items = files.map((f,i)=>({...f,number:i+1,name:f.file,used:remaining.length>0 && used.has(ids[i])}))
  const pool = items.filter(x=>!x.used)
  function select(requested) {
    if (!pool.length) throw Error('Add outfit images in Settings first.')
    const item=requested?pool.find(x=>x.path===requested):pool[randomInt(pool.length)]
    if(!item) throw Error('Outfit already worn or missing. Choose an unused look.')
    return { ...item, used: items.length - pool.length, total: items.length }
  }
  function commit(p) {
    select(p)
    if (!remaining.length) ids.forEach(id=>used.delete(id))
    used.add(p.toLowerCase())
    return {wornPaths:[...used],usedOutfits:[]}
  }
  return {items,select,commit}
}

function graph(names,text,seed,width=576,height=1024) {
  const g={}
  function add(class_type,inputs) {
    const id=String(Object.keys(g).length+1)
    g[id]={class_type,inputs}
    return [id,0]
  }
  const model=add('UNETLoader',{unet_name:'flux-2-klein-4b-fp8.safetensors',weight_dtype:'default'})
  const clip=add('CLIPLoader',{clip_name:'qwen_3_4b.safetensors',type:'flux2',device:'default'})
  const vae=add('VAELoader',{vae_name:'flux2-vae.safetensors'})
  let positive=add('CLIPTextEncode',{clip,text})
  let negative=add('ConditioningZeroOut',{conditioning:positive})
  for(const image of names) {
    const pixels=add('ImageScaleToTotalPixels',{image:add('LoadImage',{image}),upscale_method:'lanczos',megapixels:0.28,resolution_steps:16})
    const latent=add('VAEEncode',{pixels,vae})
    positive=add('ReferenceLatent',{conditioning:positive,latent})
    negative=add('ReferenceLatent',{conditioning:negative,latent})
  }
  const samples=add('SamplerCustomAdvanced',{
    noise:add('RandomNoise',{noise_seed:seed}),
    guider:add('CFGGuider',{model,positive,negative,cfg:1}),
    sampler:add('KSamplerSelect',{sampler_name:'euler'}),
    sigmas:add('Flux2Scheduler',{steps:4,width,height}),
    latent_image:add('EmptyFlux2LatentImage',{width,height,batch_size:1})
  })
  add('SaveImage',{images:add('VAEDecode',{samples,vae}),filename_prefix:'Naira'})
  return g
}
async function request(url,options={}) {
  const r=await fetch(url,{signal:AbortSignal.timeout(120000),...options})
  if(!r.ok) throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,400))
  return r
}
async function flux(base,files,text) {
  const url=new URL(base)
  if(url.protocol!=='http:' || !['localhost','127.0.0.1'].includes(url.hostname)) throw Error('Use local ComfyUI.')
  base=url.origin
  const names=[]
  const prompt=graph(files,text,randomInt(2**32))
  for(const [id,field] of [['1','unet_name'],['2','clip_name'],['3','vae_name']]) {
    const node=prompt[id]
    const info=await (await request(base+'/object_info/'+node.class_type)).json()
    const options=info[node.class_type]?.input.required[field][0]||[]
    const local='naira_qwen3_vl_4b_instruct_text.safetensors'
    if(field==='clip_name'&&!options.includes(node.inputs[field])&&options.includes(local)) node.inputs[field]=local
    if(!options.includes(node.inputs[field])) throw Error('Missing model: '+node.inputs[field]+'. Finish install_klein.py and refresh ComfyUI.')
  }
  for(const file of files) {
    const data=new FormData()
    data.append('image',new Blob([fs.readFileSync(file)]),'naira-'+randomUUID()+path.extname(file))
    const result=await (await request(base+'/upload/image',{method:'POST',body:data})).json()
    names.push(result.name)
  }
  for(const node of Object.values(prompt)) if(node.class_type==='LoadImage') node.inputs.image=names.shift()
  const job=await (await request(base+'/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})})).json()
  for(let i=0;i<600;i++){
    await sleep(2000)
    const h=(await (await request(base+'/history/'+job.prompt_id)).json())[job.prompt_id]
    if(!h) continue
    const image=Object.values(h.outputs||{}).flatMap(o=>o.images||[]).find(x=>x.type==='output')
    if(!image || h.status?.status_str==='error') throw Error('ComfyUI render failed. See job '+job.prompt_id)
    const r=await request(base+'/view?'+new URLSearchParams(image))
    return Buffer.from(await r.arrayBuffer())
  }
  throw Error('Check ComfyUI history before retrying '+job.prompt_id)
}

async function veo(key,file,prompt) {
  if(!key) throw Error('Enter Gemini API key in Settings. Veo may incur charges.')
  const base='https://generativelanguage.googleapis.com/v1beta/'
  const headers={'x-goog-api-key':key,'Content-Type':'application/json'}
  const instance={prompt:prompt||'Natural movement in the same scene. Preserve the face, outfit and product.'}
  if(file) instance.image={bytesBase64Encoded:fs.readFileSync(file).toString('base64'),mimeType:mime(file)}
  const job=await (await request(base+'models/veo-3.1-generate-preview:predictLongRunning',{method:'POST',headers,
    body:JSON.stringify({instances:[instance],parameters:{aspectRatio:'9:16',durationSeconds:8,sampleCount:1,resolution:'1080p'}})})).json()
  for(let i=0;i<120;i++) {
    await sleep(10000)
    const op=await (await request(base+job.name,{headers})).json()
    if(!op.done) continue
    const uri=op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri
    if(!uri || new URL(uri).origin!==new URL(base).origin) throw Error(op.error?.message||'Veo returned no downloadable video.')
    let res=await fetch(uri,{headers,redirect:'manual'})
    if(res.status>=300&&res.status<400) {
      const location=new URL(res.headers.get('location'),uri)
      if(location.protocol!=='https:') throw Error('Invalid video redirect')
      res=await request(location)
    }
    if(!res.ok) throw Error('Video download failed: '+res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  throw Error('Check Veo operation before retrying: '+job.name)
}
function mime(file) {return /\.png$/i.test(file)?'image/png':/\.webp$/i.test(file)?'image/webp':'image/jpeg'}
module.exports={wardrobe,graph,flux,veo,mime}

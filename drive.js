const fs=require('node:fs'), f=fs.promises, path=require('node:path'),crypto=require('node:crypto')
// Drive folder link is deliberately NOT stored here (this file is public on GitHub).
// Set it locally: Settings / config.json -> driveUrl, or paste it in the Connect Drive dialog.
const url='';
const local='G:/AI/AI Influencer'
const velvet='Products/Outfit Haul/Black Velvet Unboxing'
const routes=[
 ['Cosplay photos','Cosplay photos'],
 ['Everyday photos','Everyday photos'],
 ['Outfits','Character/Outfits'],
 ['Character','Character'],
 ['Rooms','Room plan and room'],
 ['Products','Product to showcase'],
 ['Voice','Voice'],['Drafts','Drafts'],['Ready','Ready']
]
const key=s=>s.toLowerCase().normalize('NFC')
const under=(s,p)=>key(s).startsWith(key(p)+'/')
const media=p=>/\.(webp|png|jpe?g|mp4|mov|webm|wav|mp3|m4a)$/i.test(p)
function map(name,toDrive){
 for(const photo of ['Cosplay photos/file-01.png','Everyday photos/Gemini_Generated_Image_632dad048d690b0e.png']){
  if(key(name)===key(toDrive?'Outfits/'+photo:photo))return toDrive?photo:'Outfits/'+photo
 }
 if(toDrive&&under(name,velvet)&&/^(Screenshot 2026-12-31 185(034|121|137|200|215)\.png|Character_unboxing_black_velvet_[^/]+\.mp4)$/i.test(path.posix.basename(name)))return 'Product to showcase/'+path.posix.basename(name)
 if(!toDrive&&/^Product to showcase\/(Screenshot 2026-12-31 185(034|121|137|200|215)\.png|Character_unboxing_black_velvet_[^/]+\.mp4)$/i.test(name))return velvet+'/'+path.posix.basename(name)
 if(!toDrive&&/^Room plan and room\/Room plan\.png$/i.test(name))return 'Rooms/Layouts/Room plan.png'
 if(toDrive&&key(name)==='rooms/layouts/room plan.png')return 'Room plan and room/Room plan.png'
 for(const pair of routes){
  const a=pair[toDrive?0:1],b=pair[toDrive?1:0]
  if(under(name,a))return b+name.slice(a.length)
 }
 if(!toDrive&&media(name)&&!name.includes('/'))return 'Drive Inbox/'+name
 if(toDrive&&under(name,'Drive Inbox'))return name.slice(12)
 return null
}
async function digest(p){
 const hash=crypto.createHash('sha256')
 try{for await(const buf of fs.createReadStream(p))hash.update(buf)}catch(e){throw Error('Cannot read '+p+' '+e.code)}
 return hash.digest('hex')
}
async function validate(drive,pc=local){
 const a=key(await f.realpath(drive)),b=key(await f.realpath(pc))
 if(a===b||a.startsWith(b+path.sep)||b.startsWith(a+path.sep))throw Error('Select the separate Ai influencer folder in Google Drive.')
 const dirs=(await f.readdir(drive,{withFileTypes:true})).filter(x=>x.isDirectory()).map(x=>key(x.name))
 if(!['character','room plan and room','product to showcase'].every(x=>dirs.includes(x)))throw Error('Drive unavailable or wrong folder. Select Ai influencer containing Character, Room plan and room, and Product to showcase.')
 return a
}
async function walk(root,allowed,skip,rel='',out=[]){
 for(const ent of await f.readdir(path.join(root,rel),{withFileTypes:true})){
  const name=rel?rel+'/'+ent.name:ent.name
  if(ent.name.startsWith('.')||ent.isSymbolicLink()||skip.has(key(name)))continue
  if(ent.isDirectory()){
   if(rel||allowed.has(key(name)))await walk(root,allowed,skip,name,out)
  }else if(ent.isFile()&&media(name))out.push(name)
 }
 return out
}
async function guard(root,rel){
 if(!rel||rel.split('/').some(x=>!x||/[:\\]|[ .]$/.test(x)||x.startsWith('.')))throw Error('Invalid media path')
 let dir=root
 for(const part of rel.split('/')){
  dir=path.join(dir,part)
  const st=await f.lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(st?.isSymbolicLink())throw Error('Skipping link '+rel)
 }
 return dir
}
async function copy(src,root,name,hash){
 const dest=await guard(root,name)
 await f.mkdir(path.dirname(dest),{recursive:true})
 await f.copyFile(src,dest,fs.constants.COPYFILE_EXCL)
 if(await digest(dest)!==hash)throw Error('Copy needs review: '+name)
}
async function mountedFolder(drive){
 // A Drive shortcut points at the same folder ID. Never switch by title alone.
 const parsed=path.parse(drive)
 if(!drive.includes('.shortcut-targets-by-id'))return drive
 const base=path.join(parsed.root,'My Drive')
 const sibling=path.join(base,path.basename(drive))
 try{
  const [a,b]=await Promise.all([f.stat(drive,{bigint:true}),f.stat(sibling,{bigint:true})])
  if(a.ino>0n&&a.ino===b.ino&&a.dev===b.dev)return sibling
  if(key(await f.realpath(sibling))===key(await f.realpath(drive)))return sibling
 }catch{}
 return drive
}
async function sync(drive,pc=local,now=Date.now(),dry=false){
 const id=await validate(drive,pc)
 drive=await mountedFolder(drive)
 const store=path.join(pc,'Index'),file=path.join(store,'drive-state.json')
 const old=fs.existsSync(file)?JSON.parse(await f.readFile(file,'utf8')):{}
 if(old.id&&old.id!==id)throw Error('The connected folder changed. Reconnect the original folder to keep deletion history safe.')
 const catalog=JSON.parse(await f.readFile(path.join(store,'catalog.json'),'utf8'))
 if(path.relative(catalog.root,path.join(pc,'Outfits')))throw Error('Index the AI Influencer Outfits folder first.')
 const pcSkip=new Set(),driveSkip=new Set()
 for(const row of catalog.rows){
  if(!['sheet','landscape','unreadable or changing'].includes(row.reason))continue
  const name=path.relative(pc,row.source).split(path.sep).join('/')
  pcSkip.add(key(name));driveSkip.add(key(map(name,true)))
 }
 // A sheet removed locally must not be restored from its Drive copy.
 const excluded={...old.excluded}
 for(const row of catalog.rows){
  const name=path.relative(pc,row.source).split(path.sep).join('/')
  if(['sheet','landscape'].includes(row.reason))excluded[key(name)]=true
  else if(!row.reason)delete excluded[key(name)]
 }
 for(const n of Object.keys(excluded)){pcSkip.add(n);driveSkip.add(key(map(n,true)))}
 const items=new Map(),records={...old.records},conflicts=[],pending=[],up=[],down=[],removed=[]
 const get=name=>{const k=key(name);if(!items.has(k))items.set(k,{name});return items.get(k)}
 for(const name of await walk(pc,new Set([...routes.map(x=>key(x[0].split('/')[0])),'drive inbox']),pcSkip)){
  if(map(name,true))get(name).pc=name
 }
 for(const name of await walk(drive,new Set(routes.map(x=>key(x[1].split('/')[0]))),driveSkip)){
  const dest=map(name,false)
  if(!dest||pcSkip.has(key(dest)))continue
  const row=get(dest)
  if(row.drive)row.duplicate=true
  row.drive=name
 }
 const hashes={},errors=[]
 const cacheFile=path.join(store,'drive-cache.json')
 const previous=fs.existsSync(cacheFile)?JSON.parse(await f.readFile(cacheFile,'utf8')):old.hashes
 async function fingerprint(p){
  const st=await f.stat(p)
  const stamp=st.size+'-'+st.mtimeMs+'-'+st.ctimeMs
  if(!st.isFile())throw Error('Expected a file at '+p)
  let hash=previous?.[p]?.stamp===stamp?previous[p].hash:null
  if(!hash){
   try{hash=await digest(p)}
   catch(err){
    if(st.size>32000000)throw err
    const data=await f.readFile(p)
    if(data.length!==st.size)throw err
    hash=crypto.createHash('sha256').update(data).digest('hex')
   }
  }
  hashes[p]={stamp,hash}
  return hash
 }
 const tasks=Array.from(items.values())
 await Promise.all(Array.from({length:4},async()=>{
  while(tasks.length){
   const row=tasks.shift()
   try{
    if(row.pc)row.x=await fingerprint(await guard(pc,row.pc))
    if(row.drive)row.y=await fingerprint(await guard(drive,row.drive))
   }catch(err){row.skip=true;errors.push(err.message)}
  }
 }))
 await f.writeFile(cacheFile+'.tmp',JSON.stringify(hashes))
 await f.rename(cacheFile+'.tmp',cacheFile)
 const waiting=Object.keys(records).filter(k=>records[k].awaitListing&&!items.get(k)?.drive)
 const incomplete=errors.length>0||waiting.length>0
 if(waiting.length)errors.push('Drive for desktop has stale data. Waiting for the cloud listing before uploading or recovering files.')
 for(const [k,row] of items){
  if(row.skip)continue
  try{
  if(row.pc&&!row.drive&&!records[k]&&/^Character\/(face|side|front)\.png$/i.test(row.pc)){
   const alternate={'face.png':'giv.png','front.png':'Full-Length Studio Portrait in Black and White.png','side.png':'image_20261231180231.png'}[path.basename(k)]
   const twin=items.get(key('Character/'+alternate))
   if(twin?.drive&&twin.pc&&twin.x===row.x)continue
  }
  const {name}=row,prev=records[k]
  if(row.duplicate){conflicts.push(name);continue}
  const a=row.pc&&await guard(pc,row.pc), b=row.drive&&await guard(drive,row.drive)
  const x=row.x,y=row.y
  if(a&&b){
   if(x!==y){conflicts.push(name);records[k]={conflict:true};continue}
   records[k]={hash:x,remote:row.drive}
  }else if(b){
   if(!dry)await copy(b,pc,name,y)
   down.push(name);records[k]={hash:y,remote:row.drive}
  }else if(prev){
   if(prev.hash!==x||prev.remote!==map(name,true)&&key(prev.remote)!==key(map(name,true))){conflicts.push(name);continue}
   if(prev.awaitListing){pending.push(name);continue}
   if(incomplete||!prev.missing||now-prev.missing<120000){
    records[k]={...prev,missing:prev.missing||now};pending.push(name);continue
   }
   await validate(drive,pc)
   const target=await guard(drive,prev.remote)
   const absent=await f.stat(target).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e})
   if(!absent||!fs.existsSync(path.dirname(target))||await digest(a)!==prev.hash){conflicts.push(name);continue}
   if(!dry){
    const dest=await guard(pc,'Drive Recovery/'+now+'/'+name)
    await f.mkdir(path.dirname(dest),{recursive:true})
    await f.rename(a,dest)
   }
   removed.push(name);delete records[k]
  }else{
   if(waiting.length){pending.push(name);continue}
   const dest=map(name,true)
   if(!dry)await copy(a,drive,dest,x)
   up.push(name);records[k]={hash:x,remote:dest}
  }
  }catch(err){
   const denied=['EPERM','EACCES'].includes(err.code)
   errors.push(row.name+' - '+(denied?'Write denied. Check Editor access and add the shared folder shortcut in My Drive.':err.code||err.message))
  }
 }
 for(const k of Object.keys(records))if(!items.has(k)&&!pcSkip.has(k)&&!records[k].awaitListing)delete records[k]
 const summary={up,down,removed,pending,conflicts,errors,time:now}
 if(!dry){
  await f.writeFile(file+'.tmp',JSON.stringify({id,records,hashes,summary,excluded},null,2))
  await f.rename(file+'.tmp',file)
 }
 return summary
}
module.exports={sync,validate,map,url,local}

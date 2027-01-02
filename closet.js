const fs=require('node:fs'),path=require('node:path')
const {wardrobe}=require('./production')
const home='G:/AI/AI Influencer'
const ledger=path.join(home,'worn.json')
function walkImages(dir,root=dir){
  if(!fs.existsSync(dir))return []
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(ent=>{
    const p=path.join(dir,ent.name)
    return ent.isDirectory()?walkImages(p,root):ent.isFile()&&/\.(png|jpe?g|webp)$/i.test(ent.name)?
      [{file:ent.name,path:p,type:path.relative(root,dir)||'General'}]:[]
  }).sort((a,b)=>(a.type+'|'+a.file).localeCompare(b.type+'|'+b.file))
}
const cache=path.join(home,'Index')
const defaultDir=path.join(home,'Outfits')
function catalog(dir){
  const file=path.join(cache,'catalog.json')
  if(!fs.existsSync(file))return []
  const data=JSON.parse(fs.readFileSync(file,'utf8'))
  if(path.relative(data.root,dir))return []
  const labelFile=path.join(cache,'labels.json')
  const labels=fs.existsSync(labelFile)?JSON.parse(fs.readFileSync(labelFile,'utf8')):{}
  const items=[]
  for(const row of data.rows){
    if(row.reason||row.sheet)continue
    const stat=fs.statSync(row.source,{throwIfNoEntry:false})
    if(!stat||stat.size!==row.size||Math.abs(stat.mtimeMs-row.mtime)>2)continue
    items.push({path:row.source,type:row.type,file:path.basename(row.source),tags:labels[row.sha]})
  }
  return items.sort((a,b)=>(a.type+'|'+a.file).localeCompare(b.type+'|'+b.file))
}
async function refresh(cfg){
  const run=require('node:util').promisify(require('node:child_process').execFile)
  const {stdout}=await run('F:/AI/ComfyUI_windows_portable/python_embeded/python.exe',
    ['-s',path.join(__dirname,'inventory.py'),cfg.outfitFolder||defaultDir,cache],{windowsHide:true})
  return JSON.parse(stdout)
}
function read(cfg){
  const state=fs.existsSync(ledger)?JSON.parse(fs.readFileSync(ledger,'utf8')):cfg
  return wardrobe(catalog(cfg.outfitFolder||defaultDir),state)
}
function mark(cfg,file){
  const lock=ledger+'.lock'
  const fd=fs.openSync(lock,'wx')
  try{
    const next=read(cfg).commit(file)
    fs.writeFileSync(ledger+'.tmp',JSON.stringify(next))
    fs.renameSync(ledger+'.tmp',ledger)
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
module.exports={walkImages,read,mark,refresh}
if(require.main===module){
  let input=''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',chunk=>input+=chunk)
  process.stdin.on('end',async()=>{
    try{
      const cfg=JSON.parse(fs.readFileSync(path.join(process.env.APPDATA,'ai-influencer-studio/config.json'),'utf8'))
      const {command,number,prompt,file}=JSON.parse(input)
      if(command==='mark'){mark(cfg,file);return console.log('{}')}
      const {front,side}=cfg.character||{}
      if(!front||!side)throw Error('Set both character photos in Naira Studio first.')
      const rack=read(cfg)
      if(number&&!rack.items[number-1])throw Error('Unknown outfit number')
      const pick=await require('./stylist').choose(rack,prompt,number?rack.items[number-1].path:null)
      console.log(JSON.stringify({front,side,file:pick.path,number:pick.number}))
    }catch(e){console.error(e.message);process.exitCode=1}
  })
}

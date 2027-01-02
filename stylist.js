const {spawn}=require('node:child_process')
const path=require('node:path'),fs=require('node:fs')
const {randomInt}=require('node:crypto')
const python='F:/AI/ComfyUI_windows_portable/python_embeded/python.exe'
const home='G:/AI/AI Influencer'
const db=path.join(home,'looks.sqlite')
const groups=[
 'gym activewear sportswear sporty workout fitness yoga athletic training exercise running',
 'beach resort seaside coastal swimwear bikini vacation pool tropical',
 'office corporate formal business professional workwear blazer meeting',
 'casual everyday streetwear coffee cafe shopping relaxed weekend',
 'wedding bridal festive traditional ethnic indian sari saree lehenga kurta kurti diwali',
 'party cocktail night evening club date glamorous elegant dinner',
 'winter cozy sweater knit coat cold snow',
 'summer sundress lightweight warm sunny',
 'sneakers trainers','trousers pants','denim jeans','sari saree','gray grey'
].map(s=>s.split(' '))
const colors='black white red blue yellow green orange purple gold silver pink brown beige navy cream maroon grey gray'.split(' ')
const garments='dress skirt shorts trousers pants jeans sari saree kurta kurti lehenga blazer gown jacket hoodie sweater jumpsuit swimsuit bikini leggings'.split(' ')
function words(s){return new Set(s.toLowerCase().match(/[a-z]+/g)||[])}
function rank(items,tags,prompt){
  const asked=words(prompt)
  const groupsAsked=groups.filter(g=>g.some(w=>asked.has(w)))
  const significant=[...asked].filter(w=>w.length>2&&!'the for her with and wearing this outfit from into photo show holding she character naira image'.split(' ').includes(w))
  const rated=items.map(item=>{
    const has=words(item.type+' '+item.file+' '+(item.tags||tags[item.path]||''))
    const overlaps=g=>g.some(w=>has.has(w))
    let score=groupsAsked.filter(overlaps).length*3
    for(const w of significant)if(has.has(w))score+=colors.includes(w)||garments.includes(w)?6:1
    return {item,score}
  })
  const max=Math.max(0,...rated.map(x=>x.score))
  if(!max&&(groupsAsked.length||significant.some(w=>colors.includes(w)||garments.includes(w))))throw Error('No tagged outfit fits this prompt. Try another description or pick a look manually.')
  const candidates=rated.filter(x=>x.score>=Math.ceil(max*.8)&&!x.item.used)
  if(!candidates.length)throw Error('Matching outfits are already ticked. Pick another style or choose manually.')
  return candidates.map(x=>x.item)
}
function analyze(items,query,progress=()=>{}){
  if(!items.length)throw Error('Add your wardrobe in Settings first.')
  fs.mkdirSync(home,{recursive:true})
  return new Promise((resolve,reject)=>{
    const p=spawn(python,['-s',path.join(__dirname,'wardrobe_vision.py')],{windowsHide:true})
    let buffer='',err='',result
    p.on('error',reject)
    p.stdin.on('error',reject)
    p.stdout.setEncoding('utf8')
    p.stdout.on('data',data=>{
      buffer+=data
      const lines=buffer.split('\n')
      buffer=lines.pop()
      for(const line of lines){
        if(!line.trim())continue
        let r
        try{r=JSON.parse(line)}catch{continue}
        if(r.tags)result=r
        else if(r.total)progress(r)
      }
    })
    p.stderr.on('data',d=>{err=(err+d).slice(-600)})
    p.on('close',code=>{
      if(code||!result)reject(Error('Local wardrobe analysis failed. '+err))
      else resolve(result)
    })
    p.stdin.end(JSON.stringify({paths:items.map(x=>x.path),query,db}))
  })
}
async function choose(rack,prompt,manual,progress){
  if(manual||!prompt?.trim())return rack.select(manual)
  const {tags}=await analyze(rack.items,null,progress)
  const pool=rank(rack.items,tags,prompt)
  const pick=pool[randomInt(pool.length)]
  return {...rack.select(pick.path),tags:pick.tags||tags[pick.path],matches:pool.length}
}
async function compare(rack,query,progress){
  const {tags,scores}=await analyze(rack.items,query,progress)
  return rack.items.map(x=>({...x,tags:x.tags||tags[x.path],score:scores[x.path]})).sort((a,b)=>b.score-a.score).slice(0,6)
}
module.exports={choose,compare,rank,analyze}

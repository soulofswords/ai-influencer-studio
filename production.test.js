const assert=require('node:assert/strict')
const {wardrobe,graph}=require('./production')
const files=Array.from({length:537},(_,i)=>({path:'category/'+i+'.png'}))
let cfg={}, seen=new Set()
for(let i=0;i<files.length;i++){
  const rack=wardrobe(files,cfg)
  const pick=rack.select(i===0?files[519].path:null)
  assert.equal(pick.used,i)
  assert(!seen.has(pick.path))
  assert.equal(rack.select(pick.path).path,pick.path)
  seen.add(pick.path)
  cfg=JSON.parse(JSON.stringify(rack.commit(pick.path)))
  if(i<files.length-1)assert.throws(()=>wardrobe([...files].reverse(),cfg).select(pick.path))
}
assert.equal(wardrobe(files,cfg).select().used,0)
assert.equal(wardrobe(files,wardrobe(files,cfg).commit(files[2].path)).select().used,1)
assert.throws(()=>wardrobe([],{}).select())
assert.equal(wardrobe(files,{usedOutfits:[1,2]}).select().used,2)
console.log('537 unique selections, manual pick, persistence, rollover, legacy and empty pool passed')
const g=graph(['front.png','collage.png','outfit.jpg','product.png','room.webp'],'test',2)
assert.equal(Object.values(g).filter(x=>x.class_type==='ReferenceLatent').length,10)
if(process.argv.includes('--live'))(async()=>{
  const schema=await (await fetch('http://127.0.0.1:8197/object_info')).json()
  for(const {class_type,inputs} of Object.values(g)){
    const spec=schema[class_type].input
    for(const key in spec.required)assert(key in inputs,class_type+' missing '+key)
    for(const [key,value] of Object.entries(inputs)){
      const field=spec.required[key]||spec.optional?.[key]
      assert(field,class_type+' unknown '+key)
      if(Array.isArray(value)) assert.equal(schema[g[value[0]].class_type].output[value[1]],field[0])
      else if(Array.isArray(field[0])&&!['image','unet_name','clip_name','vae_name'].includes(key))assert(field[0].includes(value),key)
    }
  }
  console.log('ComfyUI node schemas and links passed')
})()

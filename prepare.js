const fs=require('node:fs'),path=require('node:path')
const run=require('node:util').promisify(require('node:child_process').execFile)
module.exports=async function prepare(root,file,caption,filter=true){
  const video=/\.(mp4|webm|mov)$/i.test(file)
  if(!video&&!/\.(png|jpe?g|webp)$/i.test(file)) throw Error('Select an image or video.')
  const source=path.basename(file)
  const name=new Date().toISOString().replace(/[:.]/g,'-')
  const dir=path.join(path.dirname(root),'Index','prepare',name)
  fs.mkdirSync(dir,{recursive:true})
  const filtered=path.join(dir,video?'filtered.mp4':'filtered.png')
  let logo=null
  if(filter){
    const {stdout}=await run('F:/AI/ComfyUI_windows_portable/python_embeded/python.exe',
      ['-s',path.join(__dirname,'visible_logo.py'),file,filtered],{windowsHide:true})
    logo=JSON.parse(stdout)
    if(logo.frames)file=filtered
  }
  for(const [name,h] of [['post',1350],['story',1920]]) {
    const filter='[0:v]split=2[bg][fg];[bg]scale=1080:'+h+':force_original_aspect_ratio=increase,crop=1080:'+h+',setsar=1,gblur=sigma=36[base];[fg]scale=1080:'+h+':force_original_aspect_ratio=decrease,setsar=1[photo];[base][photo]overlay=(W-w)/2:(H-h)/2,format=yuv420p'
    const args=video?['-threads','4','-c:v','libx264','-preset','fast','-crf','19','-c:a','aac','-movflags','+faststart']:['-frames:v','1','-q:v','2']
    await run('ffmpeg',['-loglevel','error','-nostdin','-filter_complex_threads','3','-i',file,'-filter_complex',filter,...args,path.join(dir,name+(video?'.mp4':'.jpg'))],{windowsHide:true})
  }
  fs.writeFileSync(path.join(dir,'caption.txt'),caption||'')
  fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify({source,logo,caption:caption||'',createdAt:new Date().toISOString()},null,2))
  if(fs.existsSync(filtered))fs.unlinkSync(filtered)
  fs.mkdirSync(root,{recursive:true})
  const dest=path.join(root,name)
  fs.renameSync(dir,dest)
  return {dir:dest,logo,preview:path.join(dest,video?'story.mp4':'story.jpg')}
}

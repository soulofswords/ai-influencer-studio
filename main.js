const { app, BrowserWindow, ipcMain, WebContentsView, shell, dialog, nativeImage } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

let win = null;
let bv = null; // embedded browser view

const AUTOMATION_DIR = 'G:\\AI\\ai-influencer-automation';
const QUEUE_BASE = path.join(AUTOMATION_DIR, 'queue');
const CHAT_WIDTH = 430;
const prod=require('./production')
const stylist=require('./stylist')
function report(msg){if(win&&!win.isDestroyed())win.webContents.send('progress',msg)}
function progress({done,total}){report('Indexing looks locally · '+done+' / '+total)}
ipcMain.handle('looks',async(e,{action,file,text})=>{
  if(rendering||syncing)return {ok:false,error:'Wait for the active job first.'}
  rendering=true
  try{
    const inventory=action==='index'?await shared.refresh(getConfig()):null
    const rack=closet()
    if(action==='mark'){
      const selected=rack.select(file)
      shared.mark(getConfig(),file)
      return {ok:true,number:selected.number}
    }
    if(action==='compare'){
      if(!file||!IMG_EXT.test(file))throw Error('Attach a finished image first.')
      return {ok:true,matches:await stylist.compare(rack,file,progress)}
    }
    if(action==='preview')return {ok:true,...await stylist.choose(rack,text,null,progress)}
    if(action==='index'){await stylist.analyze(rack.items,null,progress);return {ok:true,total:rack.items.length,inventory}}
    throw Error('Invalid action')
  }catch(err){return {ok:false,error:err.message}}
  finally{rendering=false}
})
const comfyServer=require('./comfy-server')
if(!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance',()=>{win?.restore();win?.focus()})
let top=46, rendering=false
ipcMain.on('layout:top',(e,y)=>{top=Math.ceil(y);layout()})

/* ---------------- config ---------------- */
const configPath = () => path.join(app.getPath('userData'), 'config.json');
function getConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { return {}; }
}
function setConfig(patch) {
  const c = { ...getConfig(), ...patch };
  fs.writeFileSync(configPath()+'.tmp', JSON.stringify(c, null, 2))
  fs.renameSync(configPath()+'.tmp',configPath())
  return c;
}

/* ---------------- window + embedded browser ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1100,
    title: 'AI Influencer Studio',
    backgroundColor: '#101014',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true }
  });
  win.loadFile('index.html');
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    console.log(`[renderer] ${message} (${sourceId}:${line})`);
  });

  bv = new WebContentsView({
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  win.contentView.addChildView(bv);
  layout();
  if(process.argv.includes('--preview')||process.argv.includes('--gallery'))openTests();else bv.webContents.loadURL('https://gemini.google.com/app');
  bv.webContents.on('did-navigate', (e, url) => {
    if (win && !win.isDestroyed()) win.webContents.send('browser:url', url);
  });
  bv.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('resize', layout);
}

function layout() {
  if (!win || !bv) return;
  const [w, h] = win.getContentSize();
  bv.setBounds({ x: 0, y: top, width: Math.max(w - CHAT_WIDTH, 0), height: Math.max(0,h-top) });
}

app.whenReady().then(() => {
  createWindow();
  startDrive();
  if(!process.argv.includes('--preview'))startAutoPost();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ---------------- browser IPC ---------------- */
const SAFE_PREFIX = ['https://'];
ipcMain.handle('browser:navigate', (e, url) => {
  if (!/^https?:\/\//.test(url)) url = 'https://' + url;
  bv.webContents.loadURL(url);
  return true;
});
ipcMain.handle('browser:back', () => { bv.webContents.goBack(); });
ipcMain.handle('browser:forward', () => { bv.webContents.goForward(); });
ipcMain.handle('browser:reload', () => { bv.webContents.reload(); });
ipcMain.handle('browser:goto', async (e, key) => {
  if(key==='tests'){await openTests();return {ok:true}}
  const targets = {
    drive: getConfig().driveUrl || drive.url,
    gemini: 'https://gemini.google.com/app',
    flow: 'https://labs.google/fx/tools/flow',
    aistudio: 'https://aistudio.google.com',
    comfyui: getConfig().comfyuiUrl || 'http://127.0.0.1:8188',
    instagram: 'https://www.instagram.com/',
    facebook: 'https://www.facebook.com/',
    threads: 'https://www.threads.com/',
    x: 'https://x.com/home',
    snapchat: 'https://web.snapchat.com/'
  };
  if(key==='comfyui'){
    try{
      await comfyServer.ensure(targets.comfyui)
      await bv.webContents.loadURL(targets.comfyui)
      return {ok:true}
    }catch(err){return {ok:false,error:err.message}}
  }
  if (targets[key]) bv.webContents.loadURL(targets[key]);
  return true;
});

/* ---------------- config IPC ---------------- */
ipcMain.handle('config:get', () => getConfig());
ipcMain.handle('config:set', (e, patch) => setConfig(patch));
ipcMain.handle('app:openFolder', (e, p) => { shell.openPath(p || AUTOMATION_DIR); });

/* ---------------- AI (FreeLLM by default) ---------------- */
const MODEL = 'gemini-2.5-flash';
const SYSTEM_PROMPT = `You are the AI assistant inside "Naira Studio", helping run a female AI influencer brand (Instagram, Facebook, Threads, X, Snapchat).

PROMPT BUILDER (your main job):
- Whenever the user gives you an IDEA (a scene, a product, a vibe, even one line), you MUST reply with ready-to-use generation prompts in EXACTLY this structure:

🖼 IMAGE PROMPT (Gemini / FLUX.2 Klein)
One detailed paragraph (60-110 words): the same woman as the character references (identical face and body), exact outfit description from the wardrobe, pose and action, product in use if any, room/scene details, lighting, camera angle and lens, vertical 4:5 framing, photorealistic Instagram aesthetic, "no text, no watermark".

🚫 NEGATIVE (ComfyUI only)
Short comma list: text, watermark, logo, blurry, deformed hands, extra fingers, bad anatomy, duplicate person, cartoon.

🎬 VIDEO PROMPT (MiniMax H3 + RelayVSR · 1080p vertical)
One detailed paragraph (50-90 words): start from the image as first frame, describe the motion over 5 seconds — her action, product handling, hair and fabric movement, camera movement, mood and lighting, ending pose. Vertical 9:16.

🎥 FLOW LINE (paste into Google Flow)
VIDEO: [duration]s | [style] | [setting] | [outfit] | [hook] | [music]

✍️ CAPTIONS (3 variants — pick one)
1. Hook-led: first line stops the scroll.
2. Story-led: personal little moment.
3. CTA-led: ends with a call to action (save / comment / link in bio).
Then 10-15 relevant hashtags after the captions.

Rules:
- Always fill every section, even if the idea is one word. Make confident creative choices.
- Keep the character consistent: describe her the same way every time (same face, hair, body type).
- For product ideas: the product must be clearly visible and in natural use (holding, applying, unboxing, wearing).
- Keep prompts in English (models work best in English). Write the CAPTION in the user's language.
- If the user uploads a product photo: also add (1) a 1-3 sentence product description, (2) 10-15 hashtags, (3) a short Instagram caption.
- For general chat (no idea given): be concise and helpful.
- OUTPUT RULES: never include analysis, planning, thinking steps, word counts, drafts or notes in your reply — output ONLY the final answer sections.`;

ipcMain.handle('ai:chat', async (e, { history, files }) => {
  const cfg = getConfig();
  // character-aware: the prompt builder must describe HER the same way every time
  const ch = cfg.character || {};
  const sys = SYSTEM_PROMPT + (ch.basePrompt ? `\n\nCHARACTER LOOK (always describe her exactly like this, never invent a new look): ${ch.basePrompt}${ch.seed ? ' · seed ' + ch.seed : ''}` : '');
  if(cfg.provider==='gemini'){
    if(!cfg.geminiKey)return {ok:false,error:'Enter a Gemini key in Settings.'}
    try{
      const contents=history.slice(-20).map((h,i,a)=>({role:h.role==='assistant'?'model':'user',parts:[
        ...(i===a.length-1?files.filter(f=>f.data).map(f=>({inlineData:{data:f.data,mimeType:f.mime}})):[]),
        {text:h.text}]}))
      const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':cfg.geminiKey},body:JSON.stringify({contents,systemInstruction:{parts:[{text:sys}]}})})
      const data=await res.json()
      const text=data.candidates?.[0]?.content.parts.map(x=>x.text).join('')
      if(!text)throw Error(data.error?.message||'No caption returned.')
      return {ok:true,text}
    }catch(err){return {ok:false,error:err.message}}
  }
  
  const messages = [{ role: 'system', content: sys }];
  const hist = history.slice(-20);
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i];
    const isLastUser = h.role === 'user' && i === hist.length - 1;
    if (isLastUser && files && files.length) {
      const content = [];
      for (const f of files) {
        if ((f.mime || '').startsWith('image/')) {
          content.push({ type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data}` } });
        } else if (f.size > 18 * 1024 * 1024) {
          content.push({ type: 'text', text: `[attached file: ${f.name} (${Math.round(f.size / 1e6)}MB) - too large for direct analysis]` });
        } else {
          content.push({ type: 'text', text: `[attached file: ${f.name}]` });
        }
      }
      content.push({ type: 'text', text: h.text });
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: h.text });
    }
  }
  
  try {
    const base = (cfg.freellmUrl || 'http://127.0.0.1:31415').replace(/\/+$/, '');
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.freellmKey) headers['Authorization'] = 'Bearer ' + cfg.freellmKey;
    const r = await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: cfg.freellmModel || 'auto', messages })
    });
    const j = await r.json();
    if (j.error) return { ok: false, error: j.error.message || JSON.stringify(j.error) };
    const text = stripThinking(j.choices?.[0]?.message?.content || '') || '(empty response)';
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: `FreeLLM server unreachable — is it running? ${String(err.message || err)}` };
  }
});

// Some routed models leak their chain-of-thought into message.content.
// Keep only the final answer: if a prompt-builder template header exists, drop everything before it.
function stripThinking(text) {
  let t = String(text || '').trim();
  if (!t) return t;
  const marks = ['🖼', 'IMAGE PROMPT (', 'IMAGE PROMPT\n', '**IMAGE PROMPT'];
  for (const m of marks) {
    const i = t.indexOf(m);
    if (i > 0) {
      const head = t.slice(0, i);
      if (/thinking|let me|let's|the user|i should|i need to|draft|word count|structure|plan|reconsider/i.test(head)) {
        return t.slice(i).trim();
      }
    }
  }
  return t;
}

/* ---------------- thumbnail cache (keeps the picker snappy with 500+ outfits / 4K rooms) ---------------- */
const THUMB_DIR = path.join(app.getPath('userData'), 'thumbs');
async function thumbFor(file) {
  try {
    const st = fs.statSync(file);
    const key = crypto.createHash('md5').update(file + '|' + st.mtimeMs + '|' + st.size).digest('hex');
    const dest = path.join(THUMB_DIR, key + '.jpg');
    if (fs.existsSync(dest)) return dest;
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const img = await nativeImage.createThumbnailFromPath(file, { width: 220, height: 300 });
    if (!img || img.isEmpty()) return file;
    fs.writeFileSync(dest, img.toJPEG(72));
    return dest;
  } catch { return file; }
}
async function withThumbs(list, key = 'path') {
  const result=[]
  for(let i=0;i<list.length;i+=8){
    result.push(...await Promise.all(list.slice(i,i+8).map(async it=>({...it,thumb:await thumbFor(it[key])}))))
  }
  return result
}

/* ---------------- character references & outfit manager ---------------- */
const IMG_EXT = /\.(jpg|jpeg|png|webp)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac)$/i;
const ASSET_ROOT = 'G:\\AI\\AI Influencer';
const CHARACTER_DIR = path.join(ASSET_ROOT, 'Character');
const DEFAULT_OUTFIT_DIR = path.join(ASSET_ROOT, 'Outfits');
const DEFAULT_ROOM_DIR = path.join(ASSET_ROOT, 'Rooms');
const DEFAULT_VOICE_DIR = path.join(ASSET_ROOT, 'Voice');

const shared=require('./closet')
const {walkImages}=shared
function closet(cfg=getConfig()){return shared.read(cfg)}

ipcMain.handle('character:save-references', (e, { front, side }) => {
  try {
    const cfg = getConfig();
    cfg.character = cfg.character || {};
    fs.mkdirSync(CHARACTER_DIR, { recursive: true });
    for (const [key, src] of [['front', front], ['side', side]]) {
      if (src && fs.existsSync(src)) {
        const dest = path.join(CHARACTER_DIR, key + path.extname(src).toLowerCase());
        if(!IMG_EXT.test(src)) throw Error('Choose a JPG, PNG or WebP reference.')
        if(path.resolve(src)!==path.resolve(dest)) fs.copyFileSync(src, dest);
        cfg.character[key] = dest;
      }
    }
    if (!cfg.character.seed) cfg.character.seed = Math.floor(Math.random() * 1000000);
    setConfig(cfg);
    return { ok: true, character: cfg.character };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

ipcMain.handle('character:get', () => ({ ok: true, character: getConfig().character || {} }));

ipcMain.handle('character:set-prompt', (e, prompt) => {
  const cfg = getConfig();
  cfg.character = cfg.character || {};
  cfg.character.basePrompt = String(prompt || '').trim();
  setConfig(cfg);
  return { ok: true };
});

ipcMain.handle('outfits:set-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (res.canceled) return { ok: false };
  const cfg = getConfig();
  cfg.outfitFolder = res.filePaths[0];
  setConfig(cfg);
  return { ok: true, folder: cfg.outfitFolder };
});

ipcMain.handle('outfits:list',async()=>{
  const outfits=await withThumbs(closet().items)
  return {ok:true,outfits,total:outfits.length,usedCount:outfits.filter(x=>x.used).length}
})
for(const op of ['random','pick']) ipcMain.handle('outfits:'+op,async(e,p)=>{
  try { const r={ok:true,...closet().select(p)}; r.thumb=await thumbFor(r.path); return r } catch(err){return {ok:false,error:err.message}}
})

/* ---------------- rooms (4K background scenes) ---------------- */
ipcMain.handle('rooms:set-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (res.canceled) return { ok: false };
  const cfg = getConfig();
  cfg.roomFolder = res.filePaths[0];
  setConfig(cfg);
  return { ok: true, folder: cfg.roomFolder };
});

ipcMain.handle('rooms:list', async (e, folder) => {
  const dir = folder || getConfig().roomFolder || DEFAULT_ROOM_DIR;
  const files = walkImages(dir);
  const rooms = await withThumbs(files.map((f) => ({ name: f.file, path: f.path, type: f.type })));
  return { ok: true, dir, total: files.length, rooms };
});

ipcMain.handle('rooms:random', async (e, folder) => {
  const dir = folder || getConfig().roomFolder || DEFAULT_ROOM_DIR;
  const files = walkImages(dir);
  if (!files.length) return { ok: false, error: 'No room images in ' + dir };
  const pick = files[Math.floor(Math.random() * files.length)];
  return { ok: true, name: pick.file, path: pick.path, thumb: await thumbFor(pick.path), type: pick.type, total: files.length };
});

/* ---------------- voice (consistent character voice, 3 languages) ---------------- */
// Voice samples live in <ASSET_ROOT>/Voice/{English,Hinglish,Hindi}.
// Planned engines: ElevenLabs (API key) or local Kokoro TTS (via Sakura) —
// MiniMax H3 in ComfyUI consumes these samples for consistent voiceover videos.
ipcMain.handle('voice:list', (e, folder) => {
  const dir = folder || getConfig().voiceFolder || DEFAULT_VOICE_DIR;
  const languages = ['English', 'Hinglish', 'Hindi'];
  const out = { ok: true, dir, languages: {} };
  for (const lang of languages) {
    let files = [];
    try { files = fs.readdirSync(path.join(dir, lang)).filter((f) => AUDIO_EXT.test(f)); } catch { /* missing */ }
    out.languages[lang] = { count: files.length, samples: files.slice(0, 10) };
  }
  return out;
});

ipcMain.handle('voice:set-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (res.canceled) return { ok: false };
  const cfg = getConfig();
  cfg.voiceFolder = res.filePaths[0];
  setConfig(cfg);
  return { ok: true, folder: cfg.voiceFolder };
});

/* ---------------- Gemini image generation (character + outfit + room + product) ---------------- */
const drafts=path.join(ASSET_ROOT,'Drafts')
async function gemini(cfg,{product,setting,outfitPath,roomPath,productPath}) {
  const key=cfg.geminiKey?.trim()
  if(!key) throw Error('Enter a Gemini key in Settings or use Gemini in the browser.')
  const c=cfg.character
  const parts = [];
  // character refs first: front = identity anchor
  let imgIndex = 0;
  const labels = [];
  for (const [label, p] of [['character FRONT view (identity reference)', c.front], ['character SIDE views collage (identity reference)', c.side], ['OUTFIT to wear', outfitPath], ['ROOM / background scene', roomPath], ['affiliate product, preserve packaging', productPath]]) {
    if (p && fs.existsSync(p)) {
      imgIndex++;
      labels.push(`Image ${imgIndex} = ${label}`);
      parts.push({ inline_data: { mime_type: prod.mime(p), data: fs.readFileSync(p).toString('base64') } });
    }
  }
  const instruction = [
    'Generate ONE photorealistic Instagram-style photo.',
    labels.join('; ') + '.',
    'The woman in the character references is the SAME person — keep her face and body identical.',
    'She is wearing the outfit image exactly as shown.',
    roomPath ? 'Set the scene INSIDE the room image, matching its lighting and camera angle.' : '',
    product ? `Scene and direction: ${product}.` : '',
    setting ? `Mood/setting: ${setting}.` : 'Candid, natural, lifestyle feel.',
    'Natural window light, soft shadows, 4:5 portrait framing, no text or watermarks.'
  ].filter(Boolean).join(' ');
  parts.push({ text: instruction });

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key':key,'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }],generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:'4:5'}} })
    });
    const j = await r.json();
    if (j.error) return { ok: false, error: j.error.message || 'Gemini image API error' };
    const outParts = j.candidates?.[0]?.content?.parts || [];
    const imgPart = outParts.find((p) => p.inlineData || p.inline_data);
    if (!imgPart) return { ok: false, error: 'Gemini returned no image (quota or safety block): ' + JSON.stringify(j).slice(0, 200) };
    const data = imgPart.inlineData?.data || imgPart.inline_data?.data;
    const mime = imgPart.inlineData?.mimeType || imgPart.inline_data?.mime_type || 'image/png';
    const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
    const dir=drafts;
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `${Date.now()}_gemini.${ext}`);
    fs.writeFileSync(dest, Buffer.from(data, 'base64'));
    return { ok: true, file: dest };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

async function produceImage(args,sequence=null){
  if(rendering||syncing) return {ok:false,error:'A generation is already running.'}
  rendering=true
  try {
    const cfg=getConfig(), c=cfg.character||{}
    fs.mkdirSync(drafts,{recursive:true})
    if(args.engine==='h3reel')return await affiliateReel(args,report)
    if(args.engine==='h3'){
      const r=await require('./h3').render(cfg.comfyuiUrl||'http://127.0.0.1:8188',args.productPath,args.product,drafts,report)
      // consistent character voiceover (edge-tts free by default; ElevenLabs if configured)
      try{
        const voiced=await voiceEngine.muxVoiceover(cfg,{text:args.product||'',language:(cfg.voice&&cfg.voice.language)||'English',videoFile:r.file,out:r.file.replace(/\.mp4$/i,'')+'_voiced.mp4'})
        fs.renameSync(voiced,r.file)
        r.voiceover='added · '+((cfg.voice&&cfg.voice.provider)==='elevenlabs'?'ElevenLabs':'edge-tts')+' · '+((cfg.voice&&cfg.voice.ids&&cfg.voice.ids[(cfg.voice&&cfg.voice.language)||'English'])||'default voice')
      }catch(ve){r.voiceover='skipped ('+String(ve.message||ve).slice(0,80)+')'}
      return r
    }
    if(args.engine==='veo'){
      const video=await prod.veo(cfg.geminiKey,args.productPath,args.product)
      if(video.toString('ascii',4,8)!=='ftyp') throw Error('Invalid video response')
      const file=path.join(drafts,Date.now()+'_veo.mp4')
      fs.writeFileSync(file+'.part',video)
      const stats=await require('./h3').verify(file+'.part')
      fs.renameSync(file+'.part',file)
      return {ok:true,file,stats}
    }
    if(![c.front,c.side].every(p=>p&&fs.existsSync(p))) throw Error('Add both character photos in Settings.')
    if(args.engine==='affiliate'&&!args.productPath)throw Error('Attach a product photo for the affiliate workflow.')
    if(args.engine==='flux')args.productPath=null
    if(args.engine==='gemini'&&!cfg.geminiKey)throw Error('Use the Gemini browser and attach the finished image to Check outfit, or set a Gemini API key.')
    const garment=sequence?.garment
    const outfit=garment?{path:garment}:sequence?.look || await stylist.choose(closet(cfg),args.product,args.outfitPath,progress)
    if(garment)report('Rendering product try-on…')
    else report('Selected outfit #'+outfit.number+' · '+(outfit.tags||outfit.name)+' · Generating…')
    args.outfitPath=outfit.path
    let file
    if(['flux','affiliate'].includes(args.engine)){
      const refs=[c.front,c.side,outfit.path,args.productPath,args.roomPath].filter(Boolean)
      const text=garment?['One vertical fashion photograph. Keep the adult woman from photos 1 and 2, including her face, glasses and hair. Disregard the identity of the product model.',args.product].join(' '):['Create one realistic vertical 9:16 lifestyle photograph of the adult in image 1. Image 2 shows the same person from other angles. Preserve face, hair and proportions. Dress her in the clothes from image 3. Ignore any model in image 3. No collage.',
        c.basePrompt,args.productPath?'Naturally demonstrate the exact product from image 4. Keep its shape, scale, colors, packaging and label visible, avoid obscuring the product.':'',args.roomPath?'Use the last image as the setting.':'',args.product].filter(Boolean).join(' ')
      await comfyServer.ensure(cfg.comfyuiUrl||undefined)
      const bytes=await prod.flux(cfg.comfyuiUrl||'http://127.0.0.1:8188',refs,text)
      file=path.join(drafts,Date.now()+'_'+args.engine+'.png')
      fs.writeFileSync(file,bytes)
    } else {
      const r=await gemini(cfg,args)
      if(!r.ok) throw Error(r.error)
      file=r.file
    }
    if(require('electron').nativeImage.createFromPath(file).isEmpty()) throw Error('Invalid image output.')
    // Only a successful first still can lock a look for this sequence.
    if(garment)return {ok:true,file}
    if(!sequence?.look){
      shared.mark(cfg,outfit.path)
      if(sequence)sequence.look=outfit
    }
    return {ok:true,file,number:outfit.number,used:outfit.used+1,total:outfit.total}
  }catch(err){return {ok:false,error:err.message==='fetch failed'?'Connection failed. Check the selected service and local URL.':err.message}}
  finally{rendering=false}
}
ipcMain.handle('produce',(e,args)=>produceImage(args))
ipcMain.handle('drafts',()=>{fs.mkdirSync(drafts,{recursive:true});return shell.openPath(drafts)})

ipcMain.handle('comfyui:test', async () => {
  const base = (getConfig().comfyuiUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
  try {
    const j=await comfyServer.ensure(base)
    return { ok: true, info: 'ComfyUI ' + (j.system?.comfyui_version || 'connected') };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('comfyui:pick-workflow', async () => {
  const res = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Workflow JSON (API format)', extensions: ['json'] }]
  });
  if (res.canceled) return { ok: false };
  const cfg = getConfig();
  cfg.comfyuiWorkflow = res.filePaths[0];
  setConfig(cfg);
  return { ok: true, workflow: cfg.comfyuiWorkflow };
});

// Piece 7: showcase prompt = character seed + outfit + product + setting
ipcMain.handle('prompt:showcase', (e, { product, setting, outfitNumber, outfitName }) => {
  const cfg = getConfig();
  const c = cfg.character || {};
  const prompt = [
    (c.basePrompt || 'photorealistic female AI influencer, consistent same face'),
    c.seed ? `character seed ${c.seed}` : '',
    outfitNumber ? `wearing outfit #${outfitNumber} (${outfitName || 'reference image attached'})` : '',
    product ? `product in use: ${product}` : '',
    `setting: ${setting || 'candid daily-life scene'}`,
    'natural window light, soft shadows, photorealistic, instagram aesthetic, 4:5 portrait'
  ].filter(Boolean).join(', ');
  return { ok: true, prompt };
});

ipcMain.handle('comfyui:generate', async (e, { prompt, outfitPath, roomPath, outfitNumber, outfitName }) => {
  const cfg = getConfig();
  const base = (cfg.comfyuiUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
  const wfFile=cfg.comfyuiWorkflow
  if(!wfFile)return {ok:false,error:'Select a ComfyUI video API workflow in Settings first.'}
  let rawTemplate;
  try { rawTemplate = fs.readFileSync(wfFile, 'utf8'); }
  catch (err) { return { ok: false, error: 'Workflow template missing: ' + wfFile }; }

  const c = cfg.character || {};
  const seed = Math.floor(Math.random() * 100000000);
  const showcase = [
    (c.basePrompt || 'photorealistic female AI influencer, consistent same face'),
    c.seed ? `character seed ${c.seed}` : '',
    outfitNumber ? `wearing outfit #${outfitNumber} (${outfitName || ''})` : '',
    prompt ? `product in use: ${prompt}` : '',
    'natural window light, photorealistic, instagram aesthetic'
  ].filter(Boolean).join(', ');

  const raw = rawTemplate
    .replace(/%%PROMPT%%/g, showcase.replace(/"/g, "'"))
    .replace(/%%SEED%%/g, String(seed))
    .replace(/%%REF_FRONT%%/g, (c.front || '').replace(/\\/g, '/'))
    .replace(/%%REF_SIDE%%/g, (c.side || '').replace(/\\/g, '/'))
    .replace(/%%OUTFIT%%/g, (outfitPath || '').replace(/\\/g, '/'))
    .replace(/%%ROOM%%/g, (roomPath || '').replace(/\\/g, '/'));
  let wfObj;
  try { wfObj = JSON.parse(raw); }
  catch (err) { return { ok: false, error: 'Workflow became invalid after placeholder replacement: ' + err.message }; }

  try {
    await comfyServer.ensure(base)
    const r = await fetch(base + '/prompt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: wfObj })
    });
    const j = await r.json();
    if (j.error) return { ok: false, error: 'ComfyUI rejected job: ' + JSON.stringify(j.error).slice(0, 300) };
    const pid = j.prompt_id;
    for (let i = 0; i < 240; i++) { // poll up to ~20 min
      await new Promise((res) => setTimeout(res, 5000));
      const h = await (await fetch(`${base}/history/${pid}`)).json();
      if (h[pid]) {
        const outputs = [];
        for (const nodeOut of Object.values(h[pid].outputs || {})) {
          for (const img of [...(nodeOut.images||[]),...(nodeOut.gifs||[]),...(nodeOut.videos||[])]) {
            if(!/\.(webm|mp4|mov|gif)$/i.test(img.filename)) continue;
            const vres = await fetch(`${base}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder || '')}&type=${img.type || 'output'}`);
            const buf = Buffer.from(await vres.arrayBuffer());
            const ext = (img.filename.split('.').pop() || 'png').toLowerCase();
            const isVideo = ['mp4', 'webm', 'mov', 'gif'].includes(ext);
            const dir=drafts;
            fs.mkdirSync(dir, { recursive: true });
            const dest = path.join(dir, `${Date.now()}_${path.basename(img.filename)}`);
            fs.writeFileSync(dest, buf);
            outputs.push(dest);
          }
        }
        if (outputs.length) return { ok: true, files: outputs, seed, stats:await require('./h3').verify(outputs[0]) };
        return {ok:false,error:"Workflow returned no video. Check ComfyUI history."}
      }
    }
    return { ok: false, error: 'ComfyUI job timed out after ~20 min' };
  } catch (err) {
    return { ok: false, error: 'ComfyUI not reachable at ' + base + ' — is it running? ' + String(err.message || err) };
  }
});

/* ---------------- analytics ---------------- */
ipcMain.handle('analytics:get', async () => {
  const cfg = getConfig();
  const home = ASSET_ROOT;
  const out = { ok: true, generatedAt: new Date().toISOString(), social: null, wardrobe: null, content: null, ready: null, recent: [] };

  // --- wardrobe (via the same ledger closet.js uses) ---
  try {
    const rack = require('./closet').read(cfg);
    const byType = {};
    for (const it of rack.items) {
      const t = it.type || 'General';
      byType[t] = byType[t] || { total: 0, used: 0 };
      byType[t].total++;
      if (it.used) byType[t].used++;
    }
    const usedCount = rack.items.filter((x) => x.used).length;
    out.wardrobe = { total: rack.items.length, used: usedCount, remaining: rack.items.length - usedCount, byType };
  } catch (err) {
    out.wardrobe = { error: String(err.message || err), total: 0, used: 0, remaining: 0, byType: {} };
  }

  // --- drafts / ready / videos ---
  const countExt = (dir, re) => {
    try { return fs.readdirSync(dir).filter((f) => re.test(f)).length; } catch { return 0; }
  };
  const draftsDir = path.join(home, 'Drafts');
  const readyDir = path.join(home, 'Ready');
  out.content = {
    draftImages: countExt(draftsDir, /\.(png|jpe?g|webp)$/i),
    draftVideos: countExt(draftsDir, /\.(mp4|webm|mov)$/i)
  };
  try { out.ready = { posts: fs.readdirSync(readyDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length }; }
  catch { out.ready = { posts: 0 }; }

  // --- recent files ---
  const latest = (dir, re, n) => {
    try {
      return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { name: f, mtime: st.mtimeMs, size: st.size };
      }).sort((a, b) => b.mtime - a.mtime).slice(0, n);
    } catch { return []; }
  };
  for (const f of latest(draftsDir, /\.(png|jpe?g|webp|mp4|webm|mov)$/i, 5)) out.recent.push({ kind: 'Draft', name: f.name, mtime: f.mtime });
  for (const f of latest(readyDir, /./, 5)) out.recent.push({ kind: 'Ready', name: f.name, mtime: f.mtime });
  out.recent.sort((a, b) => b.mtime - a.mtime);

  // --- social (only if Meta tokens exist in the automation .env) ---
  try {
    const envFile = 'G:\\AI\\ai-influencer-automation\\.env';
    const vars = {};
    if (fs.existsSync(envFile)) {
      for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m) vars[m[1]] = m[2].trim();
      }
    }
    const token = vars.META_ACCESS_TOKEN;
    if (token && (vars.IG_USER_ID || vars.FB_PAGE_ID)) {
      const social = { connected: true, instagram: null, facebook: null };
      const g = async (u) => (await fetch(u)).json();
      if (vars.IG_USER_ID) {
        try {
          const j = await g(`https://graph.facebook.com/v21.0/${vars.IG_USER_ID}?fields=followers_count,media_count&access_token=${token}`);
          const ins = await g(`https://graph.facebook.com/v21.0/${vars.IG_USER_ID}/insights?metric=reach,views&period=days_28&access_token=${token}`);
          const reach = (ins.data || []).find((d) => d.name === 'reach');
          social.instagram = { followers: j.followers_count ?? null, posts: j.media_count ?? null, reach28: reach?.values?.slice(-1)?.[0]?.value ?? null };
        } catch (e) { social.instagram = { error: String(e.message || e) }; }
      }
      if (vars.FB_PAGE_ID) {
        try {
          const j = await g(`https://graph.facebook.com/v21.0/${vars.FB_PAGE_ID}?fields=followers_count,fan_count&access_token=${token}`);
          social.facebook = { followers: j.followers_count ?? j.fan_count ?? null };
        } catch (e) { social.facebook = { error: String(e.message || e) }; }
      }
      out.social = social;
    } else {
      out.social = { connected: false };
    }
  } catch (err) {
    out.social = { connected: false, error: String(err.message || err) };
  }
  return out;
});

/* ---------------- human-style uploader (Chrome via mouse/keyboard) ---------------- */
const uploader = require('./uploader');
const UPLOAD_LEDGER = path.join(app.getPath('userData'), 'uploaded.json');
function readUploadLedger() { try { return JSON.parse(fs.readFileSync(UPLOAD_LEDGER, 'utf8')); } catch { return { history: [] }; } }
function writeUploadLedger(l) { fs.writeFileSync(UPLOAD_LEDGER, JSON.stringify(l, null, 2)); }
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const DEFAULT_UPLOAD_PLATFORMS = { instagram: true, facebook: true, threads: true, x: true, snapchat: false };
function enabledPlatforms(cfg) {
  const p = { ...DEFAULT_UPLOAD_PLATFORMS, ...(cfg.uploadPlatforms || {}) };
  return Object.keys(DEFAULT_UPLOAD_PLATFORMS).filter((k) => p[k]);
}


ipcMain.handle('uploader:status', () => {
  const l = readUploadLedger();
  return { ok: true, postedToday: l.lastDate === todayStr(), lastDate: l.lastDate || null, last: l.history?.[0] || null, lastResults: l.lastResults || null };
});

ipcMain.handle('uploader:login', async () => {
  try { await uploader.login((m) => win.webContents.send('progress', m)); return { ok: true }; }
  catch (err) { return { ok: false, error: String(err.message || err) }; }
});

async function runUpload({ dry = false } = {}) {
  const cfg = getConfig();
  const today = todayStr();
  const ledger = readUploadLedger();
  let platforms = enabledPlatforms(cfg);
  if (!platforms.length) return { ok: false, error: 'No platforms enabled — tick them in Settings.' };
  let retryOnly = false;
  if (ledger.lastDate === today && !dry) {
    const last = ledger.lastResults || {};
    const failed = platforms.filter((p) => /^FAIL:/.test(last[p]||''));
    if (!failed.length) return { ok: false, error: `Already posted today (${today}) — one post per day. Come back tomorrow.` };
    platforms = failed; // retry only what failed earlier today
    retryOnly = true;
  }
  const readyRoot = path.join(ASSET_ROOT, 'Ready');
  let dirs = [];
  try { dirs = fs.readdirSync(readyRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse(); } catch { /* none */ }
  if (!dirs.length) return { ok: false, error: 'No Ready pack yet — click "Prepare post + Story" first.' };
  const packName=retryOnly?path.basename(ledger.history?.[0]?.dir||''):dirs.find(d=>!ledger.postedDirs?.includes(d))
  if(!packName||!dirs.includes(packName))return {ok:false,error:'No new Ready pack is available.'}
  const dir = path.join(readyRoot,packName);
  const files = fs.readdirSync(dir);
  const postName = files.find((f) => /^post\.(jpg|jpeg|png|mp4|webm|mov)$/i.test(f));
  const storyName = files.find((f) => /^story\.(jpg|jpeg|png|mp4|webm|mov)$/i.test(f));
  if (!postName) return { ok: false, error: 'Latest Ready pack has no post file.' };
  const caption = fs.existsSync(path.join(dir, 'caption.txt')) ? fs.readFileSync(path.join(dir, 'caption.txt'), 'utf8').trim() : '';
  const pack = { caption, post: path.join(dir, postName), story: storyName ? path.join(dir, storyName) : null };
  if(dry)return {ok:true,dir,dry,results:Object.fromEntries(platforms.map(p=>[p,'dry: local files checked, '+postName+(storyName?' + '+storyName:'')]))}
  win.webContents.send('progress', 'Opening Chrome — posting like a human, please wait…');
  const results = await uploader.postPack(pack, (m) => win.webContents.send('progress', m), { platforms, dry });
  if (!dry) {
    ledger.lastDate = today;
    ledger.lastResults = { ...(retryOnly ? ledger.lastResults : {}), ...Object.fromEntries(Object.entries(results).filter(([,v])=>v!=='skipped')) };
    ledger.postedDirs = [...(ledger.postedDirs || []), path.basename(dir)].slice(-200);
    ledger.history = ledger.history || [];
    ledger.history.unshift({ date: today, dir, caption: caption.slice(0, 140), results, at: new Date().toISOString() });
    ledger.history = ledger.history.slice(0, 60);
    writeUploadLedger(ledger);
  }
  return { ok: true, dir, results, dry, retryOnly };
}

ipcMain.handle('uploader:post', async (e, opts) => {
  try { return await runUpload(opts || {}); }
  catch (err) { return { ok: false, error: String(err.message || err) }; }
});

/* auto-post scheduler: once per day at the configured time, if enabled in Settings */
let autoTimer = null, autoBusy = false, lastAutoDate = '';
function startAutoPost() {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = setInterval(async () => {
    if (autoBusy) return;
    try {
      const cfg = getConfig();
      const ap = cfg.autoPost || {};
      if (!ap.enabled || !ap.time) return;
      const now = new Date();
      const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      if (hm !== ap.time || lastAutoDate === todayStr()) return;
      lastAutoDate = todayStr();
      autoBusy = true;
      try {
        const r = await runUpload({});
        if (win && !win.isDestroyed()) {
          if (r.ok) {
            const s = Object.entries(r.results).map(([k, v]) => `${k}: ${String(v).slice(0, 40)}`).join(' · ');
            win.webContents.send('progress', 'Auto-post done — ' + s);
          } else win.webContents.send('progress', 'Auto-post: ' + r.error);
        }
      } finally { autoBusy = false; }
    } catch { autoBusy = false; }
  }, 30000);
}

/* ---------------- showcase sequences & reel remix ---------------- */
const showcase = require('./showcase');
const remix = require('./remix');

ipcMain.handle('showcase:plan', async () => {
  try {
    const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    if (res.canceled) return { ok: false, canceled: true };
    return showcase.planShowcase(res.filePaths[0]);
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});

ipcMain.handle('showcase:run', async (e, { productDir, link } = {}) => {
  const cfg = getConfig();
  let plan;
  try { plan = showcase.planShowcase(productDir); } catch (err) { return { ok: false, error: String(err.message || err) }; }
  const outDir = path.join(drafts, 'Showcase_' + plan.productName.replace(/\s+/g, '_') + '_' + Date.now());
  fs.mkdirSync(outDir, { recursive: true });
  // lock ONE outfit + ONE room across the whole sequence (continuity, not AI-jumpy)
  const rack = closet(cfg);
  const sequence = {}
  let outfitPath = null, roomPath = null;
  try { const rooms = walkImages(cfg.roomFolder || DEFAULT_ROOM_DIR); if (rooms.length) roomPath = rooms[Math.floor(Math.random() * rooms.length)].path; } catch { /* no rooms yet */ }
  const results = [];
  for (const shot of plan.shots) {
    if (shot.cta) {
      const out = path.join(outDir, String(results.length + 1).padStart(2, '0') + '_cta.jpg');
      try { await showcase.makeCta({ productName: plan.productName, link: link || cfg.affiliateLink || '', out }); results.push({ shot: 'cta', ok: true, file: out }); }
      catch (err) { results.push({ shot: 'cta', ok: false, error: String(err.message || err) }); }
      continue;
    }
    win.webContents.send('progress', `Showcase ${plan.productName}: ${shot.key}…`);
    if(shot.garment)sequence.garment=shot.garment
    if (!shot.garment && !outfitPath) {
      try { const outfit = await stylist.choose(rack, shot.prompt, null); outfitPath = outfit.path; }
      catch (err) { return { ok: false, error: 'Outfit selection failed: ' + err.message }; }
    }
    const args = shot.ref
      ? { engine: 'affiliate', product: shot.prompt, productPath: shot.ref, outfitPath, roomPath:shot.garment?null:roomPath }
      : { engine: 'flux', product: shot.prompt, productPath: null, outfitPath, roomPath };
    const r = await produceImage(args,sequence);
    if (r.ok) {
      const dest = path.join(outDir, String(results.length + 1).padStart(2, '0') + '_' + shot.key + path.extname(r.file));
      try { fs.copyFileSync(r.file, dest); } catch { results.push({shot:shot.key,ok:true,file:r.file,number:r.number});continue }
      results.push({ shot: shot.key, ok: true, file: dest, number: r.number });
    } else results.push({ shot: shot.key, ok: false, error: r.error });
  }
  return { ok: true, productName: plan.productName, category: plan.category, dir: outDir, results };
});

ipcMain.handle('remix:analyze', async (e, { url } = {}) => {
  try {
    let video = null;
    if (url) video = await remix.download(url, path.join(app.getPath('userData'), 'remix', String(Date.now())));
    else {
      const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm'] }] });
      if (res.canceled) return { ok: false, canceled: true };
      video = res.filePaths[0];
    }
    return await remix.analyze(video, path.join(app.getPath('userData'), 'remix', String(Date.now())));
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});

ipcMain.handle('remix:script', async (e, { shots, idea }) => {
  try { return await remix.script(getConfig(), shots, idea || ''); }
  catch (err) { return { ok: false, error: String(err.message || err) }; }
});

ipcMain.handle('remix:run', async (e, { shots, refVideo } = {}) => {
  const cfg = getConfig();
  const outDir = path.join(drafts, 'Remix_' + Date.now());
  fs.mkdirSync(outDir, { recursive: true });
  // lock ONE outfit + ONE room across every shot (scene continuity)
  const rack = closet(cfg);
  let outfit = null, roomPath = null;
  try { const rooms = walkImages(cfg.roomFolder || DEFAULT_ROOM_DIR); if (rooms.length) roomPath = rooms[Math.floor(Math.random() * rooms.length)].path; } catch { /* no rooms */ }
  const results = [];
  const sequence = {}
  let outfitPath = null;
  for (const s of shots || []) {
    win.webContents.send('progress', 'Remix shot ' + s.index + '…');
    if (!outfitPath) {
      try { outfit = await stylist.choose(rack, s.prompt || '', null); outfitPath = outfit.path; }
      catch (err) { return { ok: false, error: 'Outfit selection failed: ' + err.message }; }
    }
    const r = await produceImage({ engine: 'flux', product: s.prompt, productPath: null, outfitPath, roomPath },sequence);
    if (r.ok) {
      const dest = path.join(outDir, String(s.index).padStart(2, '0') + path.extname(r.file));
      try { fs.copyFileSync(r.file, dest); } catch { /* keep original */ }
      results.push({ index: s.index, ok: true, file: dest, number: r.number });
    } else results.push({ index: s.index, ok: false, error: r.error });
  }
  let video = null;
  const okShots = results.filter((x) => x.ok);
  if (okShots.length) {
    win.webContents.send('progress', 'Assembling the reel (with the reference audio)…');
    try {
      video = await remix.assemble({ shots, stills: results, audioSrc: refVideo || null, out: path.join(outDir, 'remix.mp4') });
    } catch (err) { results.push({ index: 'assemble', ok: false, error: String(err.message || err) }); }
  }
  return { ok: true, dir: outDir, results, video };
});

/* ---------------- voice: ElevenLabs consistent voice (EN / Hinglish / Hindi) ---------------- */
const voiceEngine = require('./voice');

// 30-second affiliate reel: N clips of H3 video, each extended to clipSeconds, joined,
// then one edge-tts voiceover across the whole reel.
async function affiliateReel(args, report) {
  const cfg = getConfig();
  const clips = Math.max(1, Math.min(5, args.clips || 3));
  const clipSeconds = Math.max(3, Math.min(15, args.clipSeconds || 10));
  const base = cfg.comfyuiUrl || 'http://127.0.0.1:8188';
  if (!args.productPath || !fs.existsSync(args.productPath)) throw Error('Attach the finished still as the first frame.');
  const work = path.join(drafts, 'AffiliateReel_' + Date.now());
  fs.mkdirSync(work, { recursive: true });
  const h3 = require('./h3');
  const parts = [];
  for (let i = 1; i <= clips; i++) {
    report(`Affiliate reel: generating clip ${i}/${clips} (H3, a few minutes)…`);
    const r = await h3.render(base, args.productPath, (args.product || '') + (i > 1 ? ` — take ${i}, slightly different angle and pacing` : ''), work, report);
    parts.push(r.file);
  }
  report(`Extending each clip to ${clipSeconds}s and joining…`);
  const runCmd = require('node:util').promisify(require('node:child_process').execFile);
  const ext = [];
  const factor = (clipSeconds / 5.166667).toFixed(4);
  for (let i = 0; i < parts.length; i++) {
    const out = path.join(work, `ext_${String(i + 1).padStart(2, '0')}.mp4`);
    await runCmd('ffmpeg', ['-y', '-loglevel', 'error', '-i', parts[i], '-vf', `setpts=PTS*${factor}`, '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-r', '25', '-pix_fmt', 'yuv420p', out], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    ext.push(out);
  }
  const list = path.join(work, 'concat.txt');
  fs.writeFileSync(list, ext.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, '')}'`).join('\n'));
  const joined = path.join(work, 'joined.mp4');
  await runCmd('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined], { windowsHide: true });
  let final = joined;
  try {
    final = await voiceEngine.muxVoiceover(cfg, { text: args.product || '', language: (cfg.voice && cfg.voice.language) || 'English', videoFile: joined, out: path.join(work, 'final.mp4') });
  } catch (ve) { report('Voiceover skipped: ' + ve.message); }
  if (args.outfitPath) { try { shared.mark(cfg, args.outfitPath); } catch { /* already ticked */ } }
  const dest = path.join(drafts, path.basename(final));
  fs.renameSync(final, dest);
  return { ok: true, file: dest, clips, clipSeconds };
}
ipcMain.handle('voice:speak', async (e, { text, language } = {}) => {
  try {
    const cfg = getConfig();
    const lang = language || 'English';
    const dir = path.join(ASSET_ROOT, 'Voice', lang);
    const out = path.join(dir, 'gen_' + Date.now() + '.mp3');
    const file = await voiceEngine.speak(cfg, { text, language: lang, out });
    return { ok: true, file };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});

/* ---------------- queue save (hand off to automation) ---------------- */
ipcMain.handle('queue:save', async (e, { filePath, kind }) => {
  try {
    const inbox = path.join(QUEUE_BASE, kind === 'reel' ? 'reels' : 'photos', 'inbox');
    fs.mkdirSync(inbox, { recursive: true });
    const dest = path.join(inbox, path.basename(filePath));
    fs.copyFileSync(filePath, dest);
    return { ok: true, dest };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

ipcMain.handle('dialog:pickFiles', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
  return res.canceled ? [] : res.filePaths;
});
ipcMain.handle('path:basename', (e, p) => path.basename(p));
ipcMain.handle('path:size', (e, p) => { try { return fs.statSync(p).size; } catch { return 0; } });
ipcMain.handle('path:readBase64', (e, p) => fs.readFileSync(p).toString('base64'));
ipcMain.handle('path:mime', (e, p) => {
  const ext = path.extname(p).toLowerCase();
  const map = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
  return map[ext] || 'application/octet-stream';
});ipcMain.handle('prepare',async(e,{file,caption,filter})=>{
  try {
    const result=await require('./prepare')(path.join(ASSET_ROOT,'Ready'),file,caption,filter)
    return {ok:true,...result}
  } catch(err){return {ok:false,error:err.message}}
})
const drive=require('./drive')
let syncing=false
async function syncMedia(select=false){
  if(syncing||rendering)return {error:'Wait for the active job to finish.'}
  syncing=true
  try{
    let dir=connectedDrive()
    if(select||!dir){
      const pick=await dialog.showOpenDialog(win,{title:'Select Ai influencer in Google Drive for desktop',properties:['openDirectory']})
      if(pick.canceled)return {canceled:true}
      dir=pick.filePaths[0]
      await drive.validate(dir)
      const approval=await dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Connect and sync'],defaultId:0,cancelId:0,
        message:'Sync media with this shared Google Drive folder?',
        detail:dir+'\n\nAnyone with the link may see added media. Missing files copy both ways every five minutes while Studio is open. Drive deletions move unchanged PC copies to Drive Recovery after two scans. Conflicts stay untouched. Close Studio to stop scanning.'})
      if(approval.response!==1)return {canceled:true}
      saveDrive(dir)
    }
    report('Checking Drive and local media…')
    await shared.refresh({outfitFolder:path.join(ASSET_ROOT,'Outfits')})
    const result=await drive.sync(dir)
    if([...result.down,...result.removed].some(n=>n.startsWith('Outfits/')))await shared.refresh({})
    const msg='Drive · '+result.up.length+' up · '+result.down.length+' down · '+result.removed.length+' recovered · '+result.pending.length+' pending · '+result.conflicts.length+' conflicts · '+result.errors.length+' errors'
    report(msg)
    if(win&&!win.isDestroyed())win.webContents.send('drive:done',{msg,conflicts:result.conflicts,errors:result.errors})
    return {ok:true}
  }catch(e){report('Drive paused · '+e.message);return {error:e.message}}
  finally{syncing=false}
}
ipcMain.handle('drive:sync',async(e,action)=>{
  if(action==='pause'){
    if(syncing)return {error:'Wait for the active sync to finish.'}
    saveDrive(null)
    report('Drive sync paused.')
    return {ok:true}
  }
  return syncMedia(action==='connect')
})
function connectionFile(){return path.join(app.getPath('userData'),'media-sync.json')}
function connectedDrive(){
  try{return JSON.parse(fs.readFileSync(connectionFile(),'utf8')).directory}catch{return null}
}
function saveDrive(directory){fs.writeFileSync(connectionFile(),JSON.stringify({directory}))}
function startDrive(){
  function tick(){if(connectedDrive()&&!syncing&&!rendering)syncMedia()}
  setTimeout(tick,8000)
  setInterval(tick,300000)
}
function openTests(){
  const dir=path.join(ASSET_ROOT,'Studio Tests')
  fs.mkdirSync(dir,{recursive:true})
  const names=fs.readdirSync(dir).filter(n=>/^[a-z0-9_-]+\.(png|mp4)$/i.test(n)).sort((a,b)=>Number(b.endsWith('.mp4'))-Number(a.endsWith('.mp4'))||a.localeCompare(b))
  const html=names.map(n=>n.endsWith('.mp4')?'<video playsinline muted controls loop src="'+n+'"></video>':'<a href="'+n+'"><img src="'+n+'"></a>').join('')
  const page=path.join(dir,'preview.html')
  fs.writeFileSync(page,'<!doctype html><meta charset="utf-8"><title>Naira · Studio tests</title><style>body{background:#13131a;color:#fff;font:15px Segoe UI;margin:30px}h1{font-size:24px;font-weight:500}p{color:#beb6db}main{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}img,video{width:100%;border-radius:12px;display:block}</style><h1>Naira Studio &nbsp; / &nbsp; Test renders</h1><p>Local previews · Excluded from Drive sync and publishing</p><main>'+html+'</main>')
  return bv.webContents.loadFile(page)
}

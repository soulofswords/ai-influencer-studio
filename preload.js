const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  prepare:(file,caption,filter)=>ipcRenderer.invoke('prepare',{file,caption,filter}),
  looks:(action,file,text)=>ipcRenderer.invoke('looks',{action,file,text}),
  onProgress:fn=>ipcRenderer.on('progress',(e,msg)=>fn(msg)),
  drive:action=>ipcRenderer.invoke('drive:sync',action),
  onDrive:fn=>ipcRenderer.on('drive:done',(e,data)=>fn(data)),
  // browser
  navigate: (url) => ipcRenderer.invoke('browser:navigate', url),
  back: () => ipcRenderer.invoke('browser:back'),
  forward: () => ipcRenderer.invoke('browser:forward'),
  reload: () => ipcRenderer.invoke('browser:reload'),
  goto: (key) => ipcRenderer.invoke('browser:goto', key),
  onUrl: (cb) => ipcRenderer.on('browser:url', (e, url) => cb(url)),

  // config / settings
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),

  // AI
  chat: (history, files) => ipcRenderer.invoke('ai:chat', { history, files }),

  // queue handoff
  saveToQueue: (filePath, kind) => ipcRenderer.invoke('queue:save', { filePath, kind }),
  openFolder: (p) => ipcRenderer.invoke('app:openFolder', p),
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),

  // character references
  saveReferences: (front, side) => ipcRenderer.invoke('character:save-references', { front, side }),
  getCharacter: () => ipcRenderer.invoke('character:get'),
  setCharacterPrompt: (prompt) => ipcRenderer.invoke('character:set-prompt', prompt),

  // outfit manager (tick system)
  outfitsList: (folder) => ipcRenderer.invoke('outfits:list', folder),
  outfitRandom: (folder) => ipcRenderer.invoke('outfits:random', folder),
  outfitPick: p => ipcRenderer.invoke('outfits:pick',p),
  layout: y=>ipcRenderer.send('layout:top',y),
  setOutfitFolder: () => ipcRenderer.invoke('outfits:set-folder'),

  // rooms (4K backgrounds)
  roomsList: (folder) => ipcRenderer.invoke('rooms:list', folder),
  roomRandom: (folder) => ipcRenderer.invoke('rooms:random', folder),
  setRoomFolder: () => ipcRenderer.invoke('rooms:set-folder'),

  // voice library (English / Hinglish / Hindi)
  voiceList: (folder) => ipcRenderer.invoke('voice:list', folder),
  setVoiceFolder: () => ipcRenderer.invoke('voice:set-folder'),
  voiceSpeak: (args) => ipcRenderer.invoke('voice:speak', args),

  // Gemini image generation
  produce: args=>ipcRenderer.invoke('produce',args),
  drafts: ()=>ipcRenderer.invoke('drafts'),

  // analytics
  analyticsGet: () => ipcRenderer.invoke('analytics:get'),

  // showcase sequences & reel remix
  showcasePlan: () => ipcRenderer.invoke('showcase:plan'),
  showcaseRun: (args) => ipcRenderer.invoke('showcase:run', args),
  remixAnalyze: (args) => ipcRenderer.invoke('remix:analyze', args || {}),
  remixScript: (args) => ipcRenderer.invoke('remix:script', args),
  remixRun: (args) => ipcRenderer.invoke('remix:run', args),

  // human-style uploader
  uploaderStatus: () => ipcRenderer.invoke('uploader:status'),
  uploaderLogin: () => ipcRenderer.invoke('uploader:login'),
  uploaderPost: (opts) => ipcRenderer.invoke('uploader:post', opts || {}),

  // ComfyUI
  comfyTest: () => ipcRenderer.invoke('comfyui:test'),
  comfyGenerate: (args) => ipcRenderer.invoke('comfyui:generate', args),
  pickWorkflow: () => ipcRenderer.invoke('comfyui:pick-workflow'),
  showcasePrompt: (args) => ipcRenderer.invoke('prompt:showcase', args),

  // file helpers
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return null; }
  },
  basename: (p) => ipcRenderer.invoke('path:basename', p),
  fileSize: (p) => ipcRenderer.invoke('path:size', p),
  fileMime: (p) => ipcRenderer.invoke('path:mime', p),
  readBase64: (p) => ipcRenderer.invoke('path:readBase64', p)
});

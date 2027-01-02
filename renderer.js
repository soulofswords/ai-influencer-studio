/* AI Influencer Studio — renderer */

const $ = (id) => document.getElementById(id);
function fileUrl(p) { return 'file:///'+encodeURI(String(p).replaceAll('\\','/')).replaceAll('#','%23').replaceAll('?','%3F') }
const messages = $('messages');
const chipsEl = $('chips');
const toastEl = $('toast');

let history = [];          // [{role:'user'|'assistant', text}]
let pendingFiles = [];     // {name, path, mime, size, data(base64), preview}
let busy = false;

/* ---------- toast ---------- */
let toastTimer;
function toast(text, cls = '') {
  toastEl.textContent = text;
  toastEl.className = cls;
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.style.display = 'none'), 3500);
}

/* ---------- embedded browser controls ---------- */
$('backBtn').onclick = () => studio.back();
$('fwdBtn').onclick = () => studio.forward();
$('reloadBtn').onclick = () => studio.reload();
$('urlbar').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && $('urlbar').value.trim()) studio.navigate($('urlbar').value.trim());
});
studio.onUrl((url) => { $('urlbar').value = url; syncQuickButtons(url); });

new ResizeObserver(()=>studio.layout($('topbar').getBoundingClientRect().bottom)).observe($('topbar'))
document.querySelectorAll('.quick').forEach((btn) => {
  btn.onclick = async () => {
    const local=btn.dataset.key==='comfyui'
    if(local){btn.disabled=true;btn.textContent='Starting…'}
    try{
      const result=await studio.goto(btn.dataset.key)
      if(result?.error) toast(result.error,'err')
    }finally{if(local){btn.disabled=false;btn.textContent='ComfyUI'}}
  };
});
function syncQuickButtons(url) {
  document.querySelectorAll('.quick').forEach((b) => {
    const map = { drive:'drive.google.com',tests:'preview.html',gemini: 'gemini.google.com', flow: 'labs.google', aistudio: 'aistudio.google.com', comfyui: '127.0.0.1:8188', instagram: 'instagram.com', facebook: 'facebook.com', threads: 'threads.com', x: 'x.com', snapchat: 'web.snapchat.com' };
    b.classList.toggle('active', url.includes(map[b.dataset.key]));
  });
}

/* ---------- settings ---------- */
$('settingsBtn').onclick = async () => {
  try {
    const cfg = await studio.getConfig();
    $('localUrl').value=cfg.comfyuiUrl||'http://127.0.0.1:8188';
    $('setGemini').value = cfg.geminiKey || '';
    $('setFreellm').value = cfg.freellmKey || '';
    $('setFreellmUrl').value = cfg.freellmUrl || 'http://127.0.0.1:31415';
    $('setProvider').value = cfg.provider || 'freellm';
    const up = Object.assign({ instagram: true, facebook: true, threads: true, x: true, snapchat: false }, cfg.uploadPlatforms || {});
    $('platIg').checked = !!up.instagram; $('platFb').checked = !!up.facebook; $('platTh').checked = !!up.threads;
    $('platX').checked = !!up.x; $('platSnap').checked = !!up.snapchat;
    const ap = cfg.autoPost || {};
    $('autoPostOn').checked = !!ap.enabled; $('autoPostTime').value = ap.time || '';
    $('setAffLink').value = cfg.affiliateLink || '';
    const v = cfg.voice || {};
    $('voiceProvider').value = v.provider || 'edge';
    $('setEleven').value = v.elevenlabsKey || '';
    $('voiceEn').value = (v.ids && v.ids.English) || '';
    $('voiceHg').value = (v.ids && v.ids.Hinglish) || '';
    $('voiceHn').value = (v.ids && v.ids.Hindi) || '';
    toggleProviderFields();
    refreshCharacterLabels(); refreshLibrary();
  } catch (e) {
    console.error('getConfig failed:', e);
    toast('Could not load settings: ' + e, 'err');
  }
  $('settingsModal').style.display = 'flex';
};
function toggleProviderFields() {
  const p = $('setProvider').value;
  $('geminiFields').style.display = 'block';
  $('freellmFields').style.display = p === 'freellm' ? 'block' : 'none';
}
$('setProvider').onchange = toggleProviderFields;
$('setClose').onclick = () => ($('settingsModal').style.display = 'none');
$('setSave').onclick = async () => {
  let u
  try {u=new URL($('localUrl').value)} catch {}
  if(!u||u.protocol!=='http:'||!['127.0.0.1','localhost'].includes(u.hostname)) return toast('Enter a local HTTP address','err')
  await studio.setConfig({
    comfyuiUrl:u.origin,
    provider: $('setProvider').value,
    geminiKey: $('setGemini').value.trim(),
    freellmKey: $('setFreellm').value.trim(),
    freellmUrl: $('setFreellmUrl').value.trim(),
    uploadPlatforms: { instagram: $('platIg').checked, facebook: $('platFb').checked, threads: $('platTh').checked, x: $('platX').checked, snapchat: $('platSnap').checked },
    autoPost: { enabled: $('autoPostOn').checked, time: $('autoPostTime').value || '' },
    affiliateLink: $('setAffLink').value.trim(),
    voice: {
      provider: $('voiceProvider').value,
      elevenlabsKey: $('setEleven').value.trim(),
      ids: { English: $('voiceEn').value.trim(), Hinglish: $('voiceHg').value.trim(), Hindi: $('voiceHn').value.trim() }
    }
  });
  await studio.setCharacterPrompt($('setCharPrompt').value.trim());
  $('settingsModal').style.display = 'none';
  toast('Settings saved ✓', 'ok');
};

/* ---------- character refs, outfit folder, ComfyUI (settings) ---------- */
async function refreshCharacterLabels() {
  const r = await studio.getCharacter();
  const c = r.character || {};
  $('charSeed').textContent = c.seed || '—';
  $('charRefs').textContent = [c.front && 'front ✓', c.side && 'side ✓'].filter(Boolean).join(' · ') || 'none';
  if (c.basePrompt) $('setCharPrompt').value = c.basePrompt;
}
$('charFrontBtn').onclick = async () => {
  const paths = await studio.pickFiles();
  if (!paths || !paths[0]) return;
  const r = await studio.saveReferences(paths[0], null);
  toast(r.ok ? 'Front view saved ✓' : r.error, r.ok ? 'ok' : 'err');
  refreshCharacterLabels(); refreshLibrary();
};
$('charSideBtn').onclick = async () => {
  const paths = await studio.pickFiles();
  if (!paths || !paths[0]) return;
  const r = await studio.saveReferences(null, paths[0]);
  toast(r.ok ? 'Side view saved ✓' : r.error, r.ok ? 'ok' : 'err');
  refreshCharacterLabels(); refreshLibrary();
};
$('outfitFolderBtn').onclick = async () => {
  const r = await studio.setOutfitFolder();
  if (r.ok) {
    currentOutfit=null;renderOutfitBar();refreshLibrary();const list = await studio.outfitsList(r.folder);
    toast(list.ok ? `Outfits folder set — ${list.total} outfits found` : list.error, list.ok ? 'ok' : 'err');
  }
};
const roomFolderBtn = document.createElement('button');
roomFolderBtn.className = 'actbtn';
roomFolderBtn.textContent = 'Rooms folder…';
roomFolderBtn.onclick = async () => {
  const r = await studio.setRoomFolder();
  if (r.ok) {
    const list = await studio.roomsList(r.folder);
    toast(list.ok ? `Rooms folder set — ${list.total} room images found` : list.error, list.ok ? 'ok' : 'err');
  }
};
$('comfyTestBtn').parentNode.insertBefore(roomFolderBtn, $('comfyTestBtn'));
const voiceFolderBtn = document.createElement('button');
voiceFolderBtn.className = 'actbtn';
voiceFolderBtn.textContent = 'Voice folder…';
voiceFolderBtn.onclick = async () => {
  const r = await studio.setVoiceFolder();
  if (r.ok) {
    const list = await studio.voiceList(r.folder);
    const summary = Object.entries(list.languages).map(([k, v]) => `${k}: ${v.count}`).join(', ');
    toast(`Voice folder set — ${summary || 'no samples yet'}`, 'ok');
  }
};
$('comfyTestBtn').parentNode.insertBefore(voiceFolderBtn, $('comfyTestBtn'));
$('wfPickBtn').onclick = async () => {
  const r = await studio.pickWorkflow();
  toast(r.ok ? 'ComfyUI workflow set ✓' : 'No workflow selected', r.ok ? 'ok' : 'err');
};
$('comfyTestBtn').onclick = async () => {
  const r = await studio.comfyTest();
  toast(r.ok ? '✓ ' + r.info : r.error, r.ok ? 'ok' : 'err');
};

/* ---------- attachments ---------- */
async function addFile(file) {
  const p = studio.pathForFile(file);
  if (!p) { toast('Could not read that file', 'err'); return; }
  const mime = await studio.fileMime(p);
  const size = await studio.fileSize(p);
  if (!/\.(jpg|jpeg|png|webp|gif|mp4|mov|webm)$/i.test(p)) { toast('Only images and videos are supported', 'err'); return; }
  if (size > 100 * 1024 * 1024) { toast('File too large (max 100MB)', 'err'); return; }
  const item = { name: await studio.basename(p), path: p, mime, size, data: null, preview: null };
  if (mime.startsWith('image/')) {
    item.preview = fileUrl(p);
    item.data = await studio.readBase64(p);
  } else if (size <= 18 * 1024 * 1024) {
    item.data = await studio.readBase64(p); // small videos go to Gemini directly
  }
  pendingFiles.push(item);
  renderChips();
}

function renderChips() {
  chipsEl.innerHTML = '';
  pendingFiles.forEach((f, i) => {
    const chip = document.createElement('div');
    chip.className = 'chip';
    const thumb = f.preview ? `<img src="${f.preview}">` : `<div class="vidicon">🎬</div>`;
    chip.innerHTML = `${thumb}<span class="name">${f.name}</span><span class="x" data-i="${i}">✕</span>`;
    chip.querySelector('.x').onclick = () => { pendingFiles.splice(i, 1); renderChips(); };
    chipsEl.appendChild(chip);
  });
}

/* drag & drop over the whole chat panel */
const panel = $('chatPanel');
const overlay = $('dropOverlay');
let dragDepth = 0;
panel.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; overlay.style.display = 'flex'; });
panel.addEventListener('dragover', (e) => e.preventDefault());
panel.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; overlay.style.display = 'none'; } });
panel.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0; overlay.style.display = 'none';
  for (const f of e.dataTransfer.files) await addFile(f);
});
$('attachBtn').onclick = async () => {
  const paths = await studio.pickFiles();
  for (const p of paths || []) {
    pendingFiles.push({ name: await studio.basename(p), path: p, mime: await studio.fileMime(p), size: await studio.fileSize(p), data: null, preview: null });
    const f = pendingFiles[pendingFiles.length - 1];
    if (f.mime.startsWith('image/')) { f.preview = fileUrl(p); f.data = await studio.readBase64(p); }
    else if (f.size <= 18 * 1024 * 1024) f.data = await studio.readBase64(p);
  }
  renderChips();
};

/* ---------- chat ---------- */
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
});
$('sendBtn').onclick = send;
$('promptBtn').onclick = () => {
  const idea = $('chatInput').value.trim();
  if (!idea) { toast('Type your idea first — e.g. "morning coffee at a cafe with new lipstick"', 'err'); return; }
  $('chatInput').value = `Give me detailed image and video generation prompts for this idea: ${idea}`;
  send();
};
    
function addMsg(role, text, cls = '') {
  const div = document.createElement('div');
  div.className = `msg ${role} ${cls}`;
  div.textContent = text;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}
function addActions(files, captionText) {
  const row = document.createElement('div');
  row.className = 'msg-actions';
  
  const copyBtn = document.createElement('button');
  copyBtn.className = 'actbtn primary';
  copyBtn.textContent = '📋 Copy caption';
  copyBtn.onclick = () => { navigator.clipboard.writeText(captionText); toast('Copied ✓', 'ok'); };
  row.appendChild(copyBtn);
  
  // Save buttons remain
  for (const f of files.filter((f) => /\.(mp4|mov|webm)$/i.test(f.name))) {
    const b = document.createElement('button');
    b.className = 'actbtn';
    b.textContent = '📥 Save as reel';
    b.onclick = async () => {
      const r = await studio.saveToQueue(f.path, 'reel');
      toast(r.ok ? 'Saved to automation reel inbox ✓' : r.error, r.ok ? 'ok' : 'err');
    };
    row.appendChild(b);
  }
  for (const f of files.filter((f) => /\.(jpg|jpeg|png|webp|gif)$/i.test(f.name))) {
    const b = document.createElement('button');
    b.className = 'actbtn';
    b.textContent = '📸 Save as photo';
    b.onclick = async () => {
      const r = await studio.saveToQueue(f.path, 'photo');
      toast(r.ok ? 'Saved to automation photo inbox ✓' : r.error, r.ok ? 'ok' : 'err');
    };
    row.appendChild(b);
  }
  
  messages.appendChild(row);
}

async function send() {
  if (busy) return;
  const input = $('chatInput').value.trim();
  if (!input && !pendingFiles.length) return;
  if(pendingFiles.some(f=>f.mime.startsWith('image/'))&&(!input||/repeat|check.*outfit|already worn|wore before|same outfit/i.test(input)))return checkLook()
  busy = true;
  $('sendBtn').disabled = true;

  const files = [...pendingFiles];
  const shownText = input || (files.length ? `Analyze ${files.map((f) => f.name).join(', ')}` : '');
  addMsg('user', shownText);
  if (files.length) {
    const c = document.createElement('div');
    c.className = 'chips';
    files.forEach((f) => {
      const chip = document.createElement('div');
      chip.className = 'chip';
      chip.innerHTML = `${f.preview ? `<img src="${f.preview}">` : '<div class="vidicon">🎬</div>'}<span class="name">${f.name}</span>`;
      c.appendChild(chip);
    });
    messages.appendChild(c);
    messages.scrollTop = messages.scrollHeight;
  }
  history.push({ role: 'user', text: shownText });
  $('chatInput').value = '';
  pendingFiles = [];
  renderChips();

  const thinking = addMsg('assistant', '');
  thinking.innerHTML = '<span class="spinner"></span>';

  const res = await studio.chat(history, files.map((f) => ({ name: f.name, mime: f.mime, size: f.size || 0, data: f.data })));
  thinking.textContent = '';
  if (res.ok) {
    thinking.textContent = res.text;
    history.push({ role: 'assistant', text: res.text });
    lastAnalysis = res.text; // product context for showcase prompts
    addActions(files, res.text);
  } else {
    thinking.textContent = '⚠ ' + res.error;
    thinking.classList.add('error');
  }
  busy = false;
  $('sendBtn').disabled = false;
}

/* ---------- mode tabs (Image / Video) ---------- */
let currentMode = localStorage.getItem('studioMode') || 'image';
let currentOutfit = null;   // {number, name, path, used, total}
let currentRoom = null;     // {name, path}
let lastAnalysis = '';      // last AI reply, used as product context for showcase prompts

function setMode(m) {
  currentMode = m;
  localStorage.setItem('studioMode', m);
  const an = m === 'analytics';
  $('tabImage').classList.toggle('active', m === 'image');
  $('tabVideo').classList.toggle('active', m === 'video');
  $('tabAnalytics').classList.toggle('active', an);
  ['tools', 'library', 'job', 'messages', 'outfitBar', 'composer'].forEach((id) => { $(id).style.display = an ? 'none' : ''; });
  $('analyticsPanel').style.display = an ? 'flex' : 'none';
  $('engine').hidden = m === 'video';
  $('motion').hidden = m !== 'video';
  $('videoGenBtn').style.display = m === 'video' ? 'flex' : 'none';
  $('imgGenBtn').style.display = m === 'image' ? 'flex' : 'none';
  $('chatInput').placeholder = m === 'video'
    ? 'Describe the product/scene, then hit 🎬 to generate…'
    : 'Ask anything, or drag files here…';
  if (an) loadAnalytics();
}
$('tabImage').onclick = () => setMode('image');
$('tabVideo').onclick = () => setMode('video');
$('tabAnalytics').onclick = () => setMode('analytics');

/* ---------- Analytics tab ---------- */
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function anCard(val, lbl, sub) {
  return `<div class="anCard"><div class="anVal">${esc(val)}</div><div class="anLbl">${esc(lbl)}</div>${sub ? `<div class="anSub">${esc(sub)}</div>` : ''}</div>`;
}
async function loadAnalytics() {
  const panel = $('analyticsPanel');
  panel.innerHTML = '<div class="anNote"><span class="spinner"></span> Loading analytics…</div>';
  let d;
  try { d = await studio.analyticsGet(); } catch (e) { panel.innerHTML = `<div class="anNote" style="color:var(--err)">⚠ ${esc(e.message || e)}</div>`; return; }
  const w = d.wardrobe || { total: 0, used: 0, byType: {} };
  const pct = w.total ? Math.round((w.used / w.total) * 100) : 0;
  const social = d.social || {};
  const ig = social.instagram || {}, fb = social.facebook || {};
  const connected = !!social.connected;

  let html = '<div class="anNote" style="display:flex;justify-content:space-between;align-items:center"><span>Updated ' + esc(new Date(d.generatedAt).toLocaleString()) + '</span></div>';
  html += '<div class="anGrid">';
  html += anCard(connected && ig.followers != null ? ig.followers : '—', 'IG followers', connected ? (ig.reach28 != null ? `Reach 28d: ${ig.reach28}` : '') : 'Meta API not connected');
  html += anCard(connected && fb.followers != null ? fb.followers : '—', 'FB followers', connected ? '' : 'Meta API not connected');
  html += anCard(`${w.used}/${w.total}`, 'Outfits worn', w.total ? `${pct}% of wardrobe` : 'add outfits first');
  html += anCard(d.content.draftImages, 'Draft images', 'saved stills');
  html += anCard(d.content.draftVideos, 'Draft videos', 'H3 / Flow outputs');
  html += anCard(d.ready.posts, 'Ready posts', 'feed + story packs');
  html += '</div>';

  // wardrobe progress
  html += '<div class="anSection"><h3>Wardrobe cycle — ' + w.used + ' ticked · ' + (w.total - w.used) + ' left</h3>';
  html += `<div class="anBar"><i style="width:${pct}%"></i></div>`;
  const types = Object.entries(w.byType || {}).sort((a, b) => b[1].total - a[1].total);
  if (types.length) {
    html += '<div style="height:8px"></div>';
    for (const [name, t] of types) {
      const tp = t.total ? Math.round((t.used / t.total) * 100) : 0;
      html += `<div class="anBarRow"><span class="anName">${esc(name)}</span><div class="anBar"><i style="width:${tp}%;background:var(--accent2)"></i></div><span class="anCount">${t.used}/${t.total}</span></div>`;
    }
  } else {
    html += '<div class="anNote" style="margin-top:8px">No outfits indexed yet — drop images into G:\\AI\\AI Influencer\\Outfits\\&lt;type&gt; and click Index wardrobe in Settings.</div>';
  }
  html += '</div>';

  // social
  html += '<div class="anSection"><h3>Social accounts</h3>';
  if (connected) {
    html += `<div class="anList"><div>Instagram: ${ig.error ? esc(ig.error) : `followers ${ig.followers ?? '—'} · posts ${ig.posts ?? '—'} · reach 28d ${ig.reach28 ?? '—'}`}</div>`;
    html += `<div>Facebook: ${fb.error ? esc(fb.error) : `followers ${fb.followers ?? '—'}`}</div>`;
    html += '<div>X · Threads · Snapchat: no free metrics API — add accounts later</div></div>';
  } else {
    html += '<div class="anNote">Not connected. Add <b>META_ACCESS_TOKEN</b>, <b>IG_USER_ID</b> and <b>FB_PAGE_ID</b> to <b>G:\\AI\\ai-influencer-automation\\.env</b> and refresh — follower counts, post count and 28-day reach will appear here. X / Threads / Snapchat have no free metrics API.</div>';
  }
  html += '</div>';

  // recent activity
  html += '<div class="anSection"><h3>Recent activity</h3>';
  if (d.recent && d.recent.length) {
    html += '<div class="anList">';
    for (const r of d.recent) {
      html += `<div>${esc(r.kind)} · ${esc(r.name)} — ${esc(new Date(r.mtime).toLocaleDateString())}</div>`;
    }
    html += '</div>';
  } else {
    html += '<div class="anNote">Nothing yet. Generate a still with ✨ and it will show up here.</div>';
  }
  html += '</div>';

  html += '<button class="actbtn" id="anRefresh">↻ Refresh</button>';
  panel.innerHTML = html;
  $('anRefresh').onclick = loadAnalytics;
}

/* ---------- outfit bar & rooms ---------- */
function renderOutfitBar() {
  const thumb = $('outfitThumb'), label = $('outfitLabel');
  if (currentOutfit) {
    thumb.src = fileUrl(currentOutfit.thumb || currentOutfit.path);
    thumb.style.display = 'block';
    label.textContent = `Outfit #${currentOutfit.number}${currentOutfit.type && currentOutfit.type !== 'General' ? ' (' + currentOutfit.type + ')' : ''} · ${currentOutfit.used}/${currentOutfit.total} ticked`;
  } else {
    thumb.style.display = 'none';
    label.textContent = 'Auto · unused outfit';
  }
  thumb.title='Click to return to automatic selection'
  thumb.onclick=()=>{currentOutfit=null;renderOutfitBar()}
  const rl = $('roomLabel');
  rl.textContent = currentRoom ? `🏠 ${currentRoom.name.slice(0, 18)}` : '🏠 No room';
  rl.title = currentRoom ? currentRoom.path : 'Click for room options';
}
$('outfitBtn').onclick = async () => {
  if(busy)return
  busy=true
  const prompt=$('chatInput').value.trim()
  $('job').textContent='Finding unused looks…'
  let r
  try{r=await studio.looks('preview',null,prompt)}finally{busy=false;$('job').textContent=''}
  if(r.ok&&r.tags)addMsg('assistant',r.matches+' matching unused looks · #'+r.number+' · '+r.tags)
  if (!r.ok) { toast(r.error, 'err'); return; }
  currentOutfit = r;
  renderOutfitBar();
  toast(`Outfit #${r.number} preview (${r.used}/${r.total} used)`, 'ok');
};

/* ---------- picker modal (outfits with ticks / rooms) ---------- */
let pickerKind = 'outfit';
function openPicker(kind) { pickerKind=kind;$('searchLooks').value='';fillPicker();$('pickerModal').style.display='flex' }
$('searchLooks').oninput=()=>{
  const term=$('searchLooks').value.toLowerCase()
  for(const node of $('pickerGrid').children) node.hidden=!node.title.toLowerCase().includes(term)
}
async function fillPicker() {
  const grid = $('pickerGrid');
  $('pickerTitle').textContent = pickerKind === 'outfit' ? 'Pick an outfit (✓ = already used)' : 'Pick a room background';
  grid.innerHTML = '<div style="grid-column:1/-1;color:var(--muted);font-size:12px">Loading…</div>';
  const r = pickerKind === 'outfit' ? await studio.outfitsList() : await studio.roomsList();
  if (!r.ok) { grid.innerHTML = `<div style="grid-column:1/-1;color:var(--err);font-size:12px">${r.error}</div>`; return; }
  grid.innerHTML = '';
  const items = pickerKind === 'outfit' ? r.outfits : r.rooms.map((x, i) => ({ ...x, number: i + 1, used: false }));
  if(!items.length) grid.textContent='Choose a folder and click Index wardrobe in Settings for new outfits.'
  for (const it of items) {
    const d = document.createElement('div');
    d.className = 'pickItem' + (it.used ? ' used' : '');
    d.title='#'+it.number+' '+(it.type||'')+' '+it.name+' '+(it.tags||'')
    const img=document.createElement('img')
    img.loading='lazy';img.decoding='async';img.src=fileUrl(it.thumb||it.path)
    const label=document.createElement('span')
    label.className='num';label.textContent='#'+it.number+(it.used?' ✓':'')
    d.append(img,label)
    d.onclick = async () => {
      if (pickerKind === 'outfit') {
        const res = await studio.outfitPick(it.path);
        if (!res.ok) { toast(res.error, 'err'); return; }
        currentOutfit = res;
        renderOutfitBar();
        toast(`Outfit #${res.number} selected & preview (${res.used}/${res.total})`, 'ok');
      } else {
        currentRoom = { name: it.name, path: it.path, thumb: it.thumb };
        renderOutfitBar();
        toast(`Room selected: ${it.name}`, 'ok');
      }
      $('pickerModal').style.display = 'none';
    };
    grid.appendChild(d);
  }
}
$('outfitBrowseBtn').onclick = () => openPicker('outfit');
$('roomLabel').onclick = () => openPicker('room');
$('pickerClose').onclick = () => ($('pickerModal').style.display = 'none');
$('pickerRandom').onclick = async () => {
  if (pickerKind === 'outfit') { $('outfitBtn').click(); }
  else {
    const r = await studio.roomRandom();
    if (!r.ok) { toast(r.error, 'err'); return; }
    currentRoom = { name: r.name, path: r.path };
    renderOutfitBar();
    toast(`Room: ${r.name}`, 'ok');
  }
  $('pickerModal').style.display = 'none';
};


async function refreshLibrary(){
  const [list,{character:c}]=await Promise.all([studio.outfitsList(),studio.getCharacter()])
  $('library').textContent=[c.front?'Front ✓':'Add front',c.side?'Collage ✓':'Add collage',list.usedCount+' / '+list.total+' worn',(await studio.getConfig()).autoPost?.enabled?'Scheduled':'Posting off'].join('  ·  ')
}
$('drafts').onclick=()=>studio.drafts()
$('daily').onclick=async()=>{
  if(busy)return
  const [file]=(await studio.pickFiles())||[]
  if(!file)return
  busy=true
  const msg=addMsg('assistant','Preparing local feed and Story files…')
  try{
    const result=await studio.prepare(file,$('chatInput').value.trim(),$('logoFilter').checked)
    if(!result.ok){msg.textContent=result.error;return}
    const status=!result.logo?'Filter off':result.logo.frames?result.logo.label+' logo cleaned · '+result.logo.frames+' frame(s)':'No confident logo match'
    msg.textContent=status+' · Review the Story below and both local files before posting.'
    const preview=document.createElement(result.preview.endsWith('.mp4')?'video':'img')
    preview.className='draft';preview.controls=true;preview.src=fileUrl(result.preview)
    const open=document.createElement('button')
    open.className='actbtn';open.textContent='Review post and Story'
    open.onclick=()=>studio.openFolder(result.dir)
    messages.append(preview,open)
    messages.scrollTop=messages.scrollHeight
  }finally{busy=false}
}

window.addEventListener('focus',()=>{if(!busy)refreshLibrary()})
studio.onProgress(msg=>$('job').textContent=msg)

/* ---------- human-style auto upload (approve → Chrome mouse/keyboard → all platforms) ---------- */
$('approvePost').onclick=async()=>{
  if(busy)return
  if(!confirm('Post the latest Ready pack to the enabled platforms now?\n\nA Chrome window will open and upload like a human — do not touch it until it finishes.'))return
  busy=true
  const msg=addMsg('assistant','🚀 Opening Chrome and posting like a human… this takes a few minutes.')
  try{
    const r=await studio.uploaderPost({})
    if(!r.ok){msg.textContent='⚠ '+r.error;msg.classList.add('error');return}
    const lines=Object.entries(r.results).map(([k,v])=>(v.startsWith('ok')?'✅ ':(v.startsWith('dry')?'🧪 ':(v==='skipped'?'⏭ ':'⚠ ')))+k+': '+v)
    msg.textContent=(r.retryOnly?'🔁 Retrying failed platforms only\n\n':'Results for '+r.dir+'\n\n')+lines.join('\n')
    history.push({role:'assistant',text:msg.textContent})
    toast('Post run finished — results in chat','ok')
  }catch(err){msg.textContent='⚠ '+String(err.message||err);msg.classList.add('error')}
  finally{busy=false;$('job').textContent=''}
}
$('uploaderLogin').onclick=async()=>{
  if(busy)return
  busy=true
  try{
    toast('Opening Chrome — log in to each site (IG, FB, Threads, X, Snapchat), then close the window','ok')
    await studio.uploaderLogin()
    toast('Logins saved ✓','ok')
  }finally{busy=false;$('job').textContent=''}
}
$('uploaderTest').onclick=async()=>{
  if(busy)return
  if(!confirm('Check local Ready files only. No browser or upload.\n\nContinue?'))return
  busy=true
  const msg=addMsg('assistant','🧪 Dry run — checking local files…')
  try{
    const r=await studio.uploaderPost({dry:true})
    if(!r.ok){msg.textContent='⚠ '+r.error;msg.classList.add('error');return}
    const lines=Object.entries(r.results).map(([k,v])=>(v.startsWith('dry')?'🧪 ':(v==='skipped'?'⏭ ':'⚠ '))+k+': '+v)
    msg.textContent='🧪 Dry run results (nothing was posted):\n\n'+lines.join('\n')
    toast('Dry run finished — results in chat','ok')
  }catch(err){msg.textContent='⚠ '+String(err.message||err);msg.classList.add('error')}
  finally{busy=false;$('job').textContent=''}
}

/* ---------- Showcase sequence (multi-shot product storyboard) ---------- */
$('showcaseBtn').onclick=async()=>{
  if(busy)return
  const plan=await studio.showcasePlan()
  if(!plan.ok){if(!plan.canceled)toast(plan.error,'err');return}
  const list=plan.shots.map((s,i)=>`${i+1}. ${s.key}${s.cta?' (CTA end card)':s.ref?' ← '+String(s.ref).split(/[\\/]/).pop():' (generate from scratch)'}`).join('\n')
  if(!confirm(`Showcase: ${plan.productName} [${plan.category}]\n\n${list}\n\nGenerate ${plan.shots.length} shots now? (takes a few minutes)`))return
  busy=true
  const msg=addMsg('assistant',`🛍 Generating showcase for ${plan.productName}…`)
  try{
    const r=await studio.showcaseRun({productDir:plan.dir})
    if(!r.ok){msg.textContent='⚠ '+r.error;msg.classList.add('error');return}
    msg.textContent='🛍 Showcase done — '+r.dir+'\n\n'+r.results.map(x=>(x.ok?'✅ ':'⚠ ')+x.shot+(x.ok?'':(x.error?' — '+x.error:''))).join('\n')
    history.push({role:'assistant',text:msg.textContent})
    for(const shot of r.results.filter(s=>s.ok&&s.shot!=='cta')){
      const image=document.createElement('img')
      image.className='draft';image.alt=shot.shot;image.src=fileUrl(shot.file)
      messages.append(image)
      videoButton(shot.file)
    }
    await refreshLibrary()
    toast('Showcase finished — results in chat','ok')
  }catch(err){msg.textContent='⚠ '+String(err.message||err);msg.classList.add('error')}
  finally{busy=false;$('job').textContent=''}
}

/* ---------- Reel Remix ("genjutsu": copy the rhythm of a famous reel) ---------- */
$('remixBtn').onclick=async()=>{
  if(busy)return
  const a=await studio.remixAnalyze()
  if(!a.ok){if(!a.canceled)toast(a.error,'err');return}
  const idea=($('chatInput').value.trim()||prompt('What should the remix be about? (idea / product / vibe)')||'').trim()
  busy=true
  const msg=addMsg('assistant',`🎞 Reference reel: ${a.duration}s · ${a.shots.length} shots detected. Writing the script…`)
  try{
    const s=await studio.remixScript({shots:a.shots,idea})
    if(!s.ok){msg.textContent='⚠ '+s.error;msg.classList.add('error');return}
    const p=s.plan
    msg.textContent='🎞 Remix plan — '+(p.title||'untitled')+'\nMusic: '+(p.music||'—')+'\n\n'+
      (p.shots||[]).map(x=>`${x.index}. (${x.dur}s) ${x.prompt}`).join('\n\n')+
      '\n\n✍️ '+(p.caption||'')+'\n'+(p.hashtags||[]).join(' ')
    history.push({role:'assistant',text:msg.textContent})
    if(confirm(`Remix plan ready (${(p.shots||[]).length} shots).\n\nGenerate the shot images now with ComfyUI? (takes a few minutes)`)){
      $('job').textContent='Generating remix shots…'
      const r=await studio.remixRun({shots:p.shots})
      if(r.ok){
        addMsg('assistant','🎞 Remix shots done — '+r.dir+'\n\n'+r.results.map(x=>(x.ok?'✅ ':'⚠ ')+'shot '+x.index+(x.ok?'':(x.error?' — '+x.error:''))).join('\n'))
        toast('Remix shots finished','ok')
      } else toast(r.error||'Remix failed','err')
    }
  }catch(err){msg.textContent='⚠ '+String(err.message||err);msg.classList.add('error')}
  finally{busy=false;$('job').textContent=''}
}
$('indexLooks').onclick=async()=>{
  if(busy)return
  busy=true
  $('settingsModal').style.display='none'
  $('job').textContent='Indexing wardrobe locally with CLIP…'
  try{
    const r=await studio.looks('index')
    if(r.ok){currentOutfit=null;renderOutfitBar();refreshLibrary()}
    addMsg('assistant',r.ok?r.total+' selectable looks from '+r.inventory.sources+' source images. '+r.inventory.review.length+' sources held out. Type a scene and click 🎲 to preview.':r.error)
  }finally{busy=false;$('job').textContent=''}
}
function videoButton(file){
  const btn=document.createElement('button')
  btn.className='actbtn primary'
  btn.textContent='Animate this image · H3 + RelayVSR'
  btn.onclick=()=>{
    if(busy)return
    setMode('video')
    $('motion').value='h3'
    pendingFiles=[{name:file.split(/[\\/]/).pop(),path:file,mime:'image/'+(file.toLowerCase().endsWith('.png')?'png':'jpeg'),preview:fileUrl(file)}]
    renderChips()
    $('chatInput').value=''
    $('chatInput').placeholder='Describe motion, then click 🎬'
    $('chatInput').focus()
  }
  messages.appendChild(btn)
}
async function checkLook(){
  if(busy)return
  const source=pendingFiles.find(f=>/\.(jpe?g|png|webp)$/i.test(f.path))
  if(!source)return toast('Attach the finished Gemini image first.','err')
  busy=true
  $('job').textContent='Checking your wardrobe locally…'
  try{
    const r=await studio.looks('compare',source.path)
    if(!r.ok)return addMsg('assistant',r.error,'error')
    const first=r.matches[0]
    const verdict=first.score===2?'Exact file match':first.used?'Possible repeat':'Closest candidate'
    addMsg('assistant',verdict+' · #'+first.number+(first.used?' · already worn':' · unused')+'\nCompare the clothes below. Click only the matching unused look to mark it worn. If none match, leave them unchanged.')
    const grid=document.createElement('div')
    grid.className='lookResults'
    for(const look of r.matches){
      const btn=document.createElement('button'),img=document.createElement('img')
      img.src=fileUrl(look.path)
      btn.className='actbtn'
      btn.title=look.tags
      btn.disabled=look.used
      btn.append(img,'#'+look.number+(look.used?' ✓ Worn':' · Mark worn'))
      btn.onclick=async()=>{
        if(busy)return
        const marked=await studio.looks('mark',look.path)
        if(!marked.ok)return toast(marked.error,'err')
        for(const b of grid.children)b.disabled=true
        btn.textContent='#'+look.number+' ✓ Worn'
        currentOutfit=null
        renderOutfitBar()
        await refreshLibrary()
      }
      grid.append(btn)
    }
    messages.append(grid)
    videoButton(source.path)
    messages.scrollTop=messages.scrollHeight
  }finally{busy=false;$('job').textContent=''}
}
$('checkLook').onclick=checkLook
async function generate(){
  if(busy)return
  const engine=currentMode==='image'?$('engine').value:$('motion').value
  const product=$('chatInput').value.trim()
  const productPath=pendingFiles.find(f=>/\.(png|jpe?g|webp)$/i.test(f.path))?.path
  if(engine==='gemini'&&!(await studio.getConfig()).geminiKey){
    await studio.goto('gemini')
    return addMsg('assistant','Gemini web is open. Create your image there and drop it here for Check outfit. Direct API generation requires a key.')
  }
  if(engine==='h3'&&pendingFiles.length!==1)return toast('Attach one finished still for H3.','err')
  if(engine==='h3reel'&&pendingFiles.length!==1)return toast('Attach one finished still — it becomes the first frame of every 10s clip.','err')
  if(engine==='flow'){
    await navigator.clipboard.writeText('Vertical 1080 × 1920 product film, 8 seconds. Preserve the reference person and packaging. Show the product clearly in use. '+product)
    await studio.goto('flow')
    return addMsg('assistant','Flow prompt copied. Paste it into Flow and upload the finished Naira photo and product there.')
  }
  busy=true
  const msg=addMsg('assistant','Generating with '+engine+'…')
  try{
    if(engine==='flux'&&productPath)throw Error('Use the affiliate workflow to include your attached product, or remove it for character only.')
    if(engine==='affiliate'&&pendingFiles.filter(f=>f.mime.startsWith('image/')).length!==1)throw Error('Attach one product reference.')
    const args={engine,product,productPath,outfitPath:currentOutfit?.path,roomPath:currentRoom?.path}
    if(engine==='h3reel'){args.clips=3;args.clipSeconds=10}
    const result=engine==='custom'?await studio.comfyGenerate({...args,prompt:product}):await studio.produce(args)
    if(!result.ok) throw Error(result.error)
    const file=result.file||result.files[0]
    msg.textContent=(result.number?'Outfit #'+result.number+' ✓ · '+result.used+'/'+result.total+'\n':'')+file
    if(result.number){currentOutfit=null;renderOutfitBar();await refreshLibrary()}
    const preview=document.createElement(/\.mp4$/i.test(file)?'video':'img')
    preview.className='draft';preview.controls=true;preview.src=fileUrl(file);messages.append(preview)
    if(result.number)videoButton(file)
    if(result.stats)msg.textContent+=' · '+result.stats.width+' × '+result.stats.height
    messages.scrollTop=messages.scrollHeight
  }catch(err){msg.textContent=err.message;msg.classList.add('error')}
  finally{busy=false;$('job').textContent=''}
}
$('imgGenBtn').onclick=$('videoGenBtn').onclick=generate
$('outfitReset').hidden=true
$('outfitReset').style.display='none'
setMode(currentMode)
renderOutfitBar()
refreshLibrary()
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('pickerModal').style.display=$('settingsModal').style.display='none'})
addMsg('assistant',`Naira Studio

Settings · Add front and side references, choose the wardrobe and use Index wardrobe after adding individual photos. Landscape sheets are skipped.

Drive · Sync now checks the connected folder. While Studio is open it checks every five minutes. Pause sync to stop.

Everyday · Make an image in the Gemini browser. Drag the result here and press Check outfit. Review the suggested matches before marking one worn.

ComfyUI · Choose Character or Affiliate. Describe the scene and use 🎲 for a matching outfit or 📂 for a manual pick. Affiliate requires one product photo. ✨ makes the still.

Video · Choose Animate under a still, describe the motion, then press 🎬 for a vertical 1080p MP4.`)
for(const [id,action] of [['connectDrive','connect'],['syncDrive','sync'],['pauseDrive','pause']]){
  $(id).onclick=async()=>{
    if(busy)return
    busy=true
    try{
      const r=await studio.drive(action)
      if(r.error)addMsg('assistant',r.error,'error')
      else if(!r.canceled)toast(action==='pause'?'Sync paused':'Drive scan complete','ok')
    }finally{busy=false}
  }
}
let lastDriveReport=''
studio.onDrive(({msg,conflicts,errors=[]})=>{
  const signature=JSON.stringify([conflicts,errors])
  if(signature===lastDriveReport){refreshLibrary();return}
  lastDriveReport=signature
  if(errors.length)addMsg('assistant','Sync will retry these files.\n'+errors.join('\n'),'error')
  if(conflicts.length)addMsg('assistant',msg+'\nReview these files on both sides. Neither version was replaced.\n'+conflicts.join('\n'))
  refreshLibrary()
})

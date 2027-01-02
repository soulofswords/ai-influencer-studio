// "Genjutsu" reel remix: analyze a reference reel's cut structure (scene changes + keyframes),
// then have the LLM write a shot-by-shot script that mirrors that rhythm with our character.

const fs = require('node:fs');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);

async function probeDuration(video) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video], { windowsHide: true });
  return parseFloat(stdout) || 0;
}

async function analyze(video, outDir) {
  if (!fs.existsSync(video)) throw Error('Reference reel not found.');
  const dur = await probeDuration(video);
  let stderr = '';
  try {
    ({ stderr } = await run('ffmpeg', ['-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], { maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
  } catch (e) { stderr = e.stderr || ''; }
  const cuts = [0];
  for (const m of String(stderr).matchAll(/pts_time:([\d.]+)/g)) {
    const t = parseFloat(m[1]);
    if (t > 0.3 && t < dur - 0.3) cuts.push(t);
  }
  cuts.push(dur);
  const uniq = [...new Set(cuts.map((t) => Math.round(t * 10) / 10))].sort((a, b) => a - b);
  const shots = [];
  fs.mkdirSync(outDir, { recursive: true });
  for (let i = 0; i < uniq.length - 1; i++) {
    const start = uniq[i];
    const d = Math.max(0.4, uniq[i + 1] - uniq[i]);
    const key = path.join(outDir, 'ref_' + String(i + 1).padStart(2, '0') + '.jpg');
    try { await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start), '-i', video, '-frames:v', '1', '-q:v', '3', key], { windowsHide: true }); } catch { /* keyframe optional */ }
    shots.push({ index: i + 1, start: +start.toFixed(1), dur: +d.toFixed(1), keyframe: fs.existsSync(key) ? key : null });
  }
  return { ok: true, video, duration: +dur.toFixed(1), shots };
}

// ask the LLM to write a script for each shot (same rhythm, our character/product)
async function script(cfg, shots, idea) {
  const base = (cfg.freellmUrl || 'http://127.0.0.1:31415').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.freellmKey) headers['Authorization'] = 'Bearer ' + cfg.freellmKey;
  const shotList = shots.map((s) => `shot ${s.index}: ${s.dur}s`).join(', ');
  const sys = 'You are a reel director. You receive a reference reel cut structure and an idea. Return STRICT JSON only (no markdown fences, no commentary): {"title":"...","music":"...","caption":"...","hashtags":["#..."],"shots":[{"index":1,"prompt":"detailed vertical 4:5 image prompt for the first frame of this shot (character, outfit, action, room, lighting, photorealistic, no text)","text":"optional on-screen text, max 5 words"}]}';
  const user = `Reference reel cut structure: ${shotList}. Total ${shots.reduce((a, s) => a + s.dur, 0).toFixed(1)}s. Idea: ${idea}. Write ${shots.length} shots that mirror this rhythm for our AI influencer.`;
  const r = await fetch(base + '/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model: cfg.freellmModel || 'auto', messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }) });
  const j = await r.json();
  if (j.error) throw Error(j.error.message || 'FreeLLM error');
  let text = (j.choices?.[0]?.message?.content || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a >= 0 && b > a) text = text.slice(a, b + 1);
  let plan;
  try { plan = JSON.parse(text); } catch { throw Error('Model did not return valid JSON — try again.'); }
  plan.shots = (plan.shots || []).slice(0, shots.length).map((s, i) => ({ ...s, index: i + 1, dur: shots[i].dur }));
  return { ok: true, plan };
}

// download a reel by URL via yt-dlp (tripper pattern: yt-dlp → ffmpeg scene detect)
async function download(url, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, 'reference.mp4');
  try {
    await run('yt-dlp', ['--no-playlist', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '-o', out, url], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {
    throw Error('yt-dlp failed or is not installed. Install it with: pip install yt-dlp  (then retry). ' + String(e.message || e).slice(0, 200));
  }
  if (!fs.existsSync(out)) throw Error('yt-dlp did not produce a file (platform may block downloads).');
  return out;
}

// assemble generated stills into a vertical reel, keeping the reference reel's audio
// shots: [{index, dur}], stills: [{index, file}], audioSrc: reference video (audio track reused)
async function assemble({ shots, stills, audioSrc, out }) {
  const inputs = [];
  const parts = [];
  const chains = [];
  let idx = 0;
  for (const s of shots) {
    const still = stills.find((x) => x.index === s.index && x.ok);
    if (!still) continue;
    inputs.push('-loop', '1', '-t', String(s.dur), '-i', still.file);
    const frames = Math.max(2, Math.round(s.dur * 25));
    chains.push(`[${idx}:v]scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,setsar=1,zoompan=z='min(zoom+0.0004,1.12)':d=${frames}:s=1080x1920:fps=25,format=yuv420p[v${idx}]`);
    parts.push(`[v${idx}]`);
    idx++;
  }
  if (!idx) throw Error('No generated shots to assemble.');
  const args = [...inputs];
  if (audioSrc && fs.existsSync(audioSrc)) args.push('-i', audioSrc);
  const filter = chains.join(';') + ';' + parts.join('') + `concat=n=${idx}:v=1:a=0[vout]`;
  args.push('-filter_complex', filter, '-map', '[vout]');
  if (audioSrc && fs.existsSync(audioSrc)) args.push('-map', `${idx}:a`, '-c:a', 'aac', '-b:a', '128k', '-shortest');
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', out);
  await run('ffmpeg', args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  return out;
}

module.exports = { analyze, script, download, assemble };

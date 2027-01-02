// Consistent character voice across English, Hinglish and Hindi.
// Providers:
//   'edge'       — Microsoft neural voices via edge-tts CLI (FREE, unlimited, needs `pip install edge-tts`)
//   'elevenlabs' — paid API, one voice ID + eleven_multilingual_v2 for all three languages
// Generated samples double as reference audio for MiniMax H3 in ComfyUI.

const fs = require('node:fs');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);

const API = 'https://api.elevenlabs.io/v1/text-to-speech/';
const EDGE_DEFAULTS = { English: 'en-IN-NeerjaNeural', Hinglish: 'hi-IN-SwaraNeural', Hindi: 'hi-IN-SwaraNeural' };

async function speakEdge(cfg, { text, language, out }) {
  const ids = Object.assign({}, EDGE_DEFAULTS, (cfg.voice && cfg.voice.ids) || {});
  const voiceName = ids[language] || ids.English;
  if (!voiceName) throw Error('No voice set for ' + language);
  await run('edge-tts', ['--voice', voiceName, '--text', String(text), '--write-media', out], { windowsHide: true });
  if (!fs.existsSync(out)) throw Error('edge-tts produced no file (is it installed? pip install edge-tts)');
  return out;
}

async function speakEleven(cfg, { text, language, out }) {
  const v = cfg.voice || {};
  const key = (v.elevenlabsKey || '').trim();
  if (!key) throw Error('Add your ElevenLabs API key in Settings (⚙) first.');
  const ids = v.ids || {};
  const voiceId = (ids[language] || ids.English || '').trim();
  if (!voiceId) throw Error(`No ElevenLabs voice ID set for ${language} (and no English fallback). Add it in Settings.`);
  const r = await fetch(API + voiceId, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: 'eleven_multilingual_v2',
      voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.3 },
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    throw Error('ElevenLabs error ' + r.status + ': ' + t.slice(0, 220));
  }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(out, buf);
  return out;
}

async function speak(cfg, { text, language = 'English', out }) {
  if (!text || !text.trim()) throw Error('Nothing to speak.');
  const provider = (cfg.voice && cfg.voice.provider) || 'edge';
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (provider === 'elevenlabs') return speakEleven(cfg, { text, language, out });
  return speakEdge(cfg, { text, language, out });
}

// generate voiceover audio, then mux it into a silent video (H3 output)
async function muxVoiceover(cfg, { text, language = 'English', videoFile, out }) {
  const tmp = out.replace(/\.(mp4|webm|mov)$/i, '') + '_vo.mp3';
  await speak(cfg, { text, language, out: tmp });
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', videoFile, '-i', tmp, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', out], { windowsHide: true });
  fs.unlinkSync(tmp);
  return out;
}

module.exports = { speak, muxVoiceover, EDGE_DEFAULTS };

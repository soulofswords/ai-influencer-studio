// Showcase sequence planner + CTA end-card generator.
// Turns a product folder (box / contents / steps / before-after / hero photos)
// into a shot-by-shot storyboard: anime figure => box -> contents -> assembly -> display -> CTA;
// makeup => box -> inner -> product -> apply -> before -> after -> CTA.

const fs = require('node:fs');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);

const IMG = /\.(png|jpe?g|webp)$/i;

const TEMPLATES = {
  'Anime Figures': [
    { key: 'box', match: /box|outer|package/i, prompt: 'Hold the anime figure box beside her face, the front artwork clearly visible to camera' },
    { key: 'contents', match: /content|inside|inner|parts/i, prompt: 'Lay out every item from inside the package on a clean desk and gesture at them' },
    { key: 'assembly', match: /step|assemble|assembly|build/i, prompt: 'Assemble the figure step by step, hands placing the parts, progress clearly visible' },
    { key: 'display', match: /final|display|hero|shelf/i, prompt: 'Show the fully assembled figure displayed on a shelf beside her, proud smile' },
    { key: 'cta', cta: true },
  ],
  'Makeup': [
    { key: 'box', match: /box|outer|package/i, prompt: 'Hold the makeup outer box beside her face, branding clearly visible' },
    { key: 'inner', match: /inner|inside|packaging|open/i, prompt: 'Show the opened package with the inner packaging and the product sitting inside' },
    { key: 'hero', match: /hero|product|bottle|lipstick|tube|compact/i, prompt: 'Hold the product itself close to camera, label clearly visible' },
    { key: 'apply', match: /apply|use|swatch/i, prompt: 'Apply the makeup product naturally, show the texture and colour payoff' },
    { key: 'before', match: /before/i, prompt: 'Before shot: natural bare face, soft smile, good light' },
    { key: 'after', match: /after/i, prompt: 'After shot: finished glowing look using the product, confident smile' },
    { key: 'cta', cta: true },
  ],
  'Cosplay Unboxing': [
    { key: 'box', match: /box|outer|package/i, prompt: 'Hold the cosplay package beside her face, show the artwork' },
    { key: 'contents', match: /content|inside|parts/i, prompt: 'Lay out all the costume pieces and accessories from the package' },
    { key: 'wear', match: /wear|try|worn|final/i, prompt: 'Wearing the full cosplay outfit, playful pose, every piece visible' },
    { key: 'cta', cta: true },
  ],
  'Outfit Haul': [
    { key: 'box', match: /bag|box|package|outer/i, prompt: 'Hold the shopping bag or parcel beside her face' },
    { key: 'flat', match: /flat|layout|all/i, prompt: 'Lay the outfit pieces flat on the bed and point at them' },
    { key: 'wear', match: /wear|try|worn|final/i, prompt: 'Wearing the outfit, full-body mirror-style shot, confident pose' },
    { key: 'cta', cta: true },
  ],
  'Everyday Use': [
    { key: 'box', match: /box|outer|package/i, prompt: 'Hold the product box beside her face, show branding clearly' },
    { key: 'contents', match: /content|inside|inner|parts/i, prompt: 'Show everything that came inside the package, laid out and pointed at' },
    { key: 'hero', match: /hero|product|front/i, prompt: 'Hold the product itself close to camera, label clearly visible' },
    { key: 'use', match: /use|apply|wear|demo/i, prompt: 'Use the product naturally in her daily life' },
    { key: 'cta', cta: true },
  ],
};

function categoryOf(dir) {
  const p = dir.toLowerCase();
  if (p.includes('anime')) return 'Anime Figures';
  if (p.includes('makeup')) return 'Makeup';
  if (p.includes('cosplay')) return 'Cosplay Unboxing';
  if (p.includes('outfit haul') || p.includes('outfithaul') || p.includes('outfit_haul')) return 'Outfit Haul';
  return 'Everyday Use';
}

function planShowcase(productDir) {
  if (!fs.existsSync(productDir)) throw Error('Product folder not found: ' + productDir);
  const files = fs.readdirSync(productDir).filter((f) => IMG.test(f)).sort();
  const category = categoryOf(productDir);
  const tpl = TEMPLATES[category] || TEMPLATES['Everyday Use'];
  const productName = path.basename(productDir).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const hero = files[0] || null;
  if(!hero) throw Error('Choose a product folder containing photos.')
  // A garment sold as the product supplies the clothing reference itself.
  if(category==='Outfit Haul' && files.length>=2 && !files.some(f=>/box|bag|parcel|package/i.test(f))){
    const views=['front','back','detail','neckline','three-quarter']
    const shots=[files.length-1,...files.slice(1,-1).map((_,i)=>i+1)].map(i=>({
      key:i===files.length-1?'wear':views[i]||'angle-'+i,
      garment:path.join(productDir,hero),ref:path.join(productDir,files[i]),
      prompt:'Wear the exact garment from images 3 and 4. Preserve the cut, color, material and details. '+
        (i===files.length-1?'Full length front view, relaxed smile.':'Follow the camera angle and framing of image 4.')+
        ' Soft daylight, warm beige studio walls.'
    }))
    return {ok:true,productName,category,dir:productDir,files,shots,tryOn:true}
  }
  const shots = [];
  for (const t of tpl) {
    if (t.cta) { shots.push({ key: 'cta', cta: true, prompt: 'End card: where to buy' }); continue; }
    const m = t.match ? files.find((f) => t.match.test(f)) : null;
    const ref = m || hero; // fall back to the hero photo when the exact shot photo is missing
    shots.push({
      key: t.key,
      ref: ref ? path.join(productDir, ref) : null,
      prompt: `Product "${productName}" — ${t.prompt}. Vertical 4:5, photorealistic, instagram aesthetic, no text, no watermark.`,
    });
  }
  return { ok: true, productName, category, dir: productDir, files, shots };
}

// CTA end card: brand-colour vertical card with product name + where to buy + link
async function makeCta({ productName, link, out }) {
  const font = 'C\\:/Windows/Fonts/arialbd.ttf';
  const esc = (s) => String(s || '').replace(/\\/g, '').replace(/:/g, '\\:').replace(/'/g, '').replace(/%/g, '').replace(/,/g, '');
  const l1 = esc(productName.slice(0, 26));
  const l2 = 'Where to buy';
  const l3 = esc((link || '').replace(/^https?:\/\//, '').slice(0, 42) || 'link in bio');
  const vf = [
    `drawtext=fontfile='${font}':text='${l1}':fontcolor=white:fontsize=72:x=(w-text_w)/2:y=600`,
    `drawtext=fontfile='${font}':text='${l2}':fontcolor=0xffe08a:fontsize=44:x=(w-text_w)/2:y=760`,
    `drawtext=fontfile='${font}':text='${l3}':fontcolor=white:fontsize=40:x=(w-text_w)/2:y=850`,
  ].join(',');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x7c5cff:s=1080x1350', '-vf', vf, '-frames:v', '1', '-q:v', '2', out], { windowsHide: true });
  return out;
}

module.exports = { planShowcase, makeCta, categoryOf, TEMPLATES };

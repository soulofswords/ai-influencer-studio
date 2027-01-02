// Human-style browser uploader: drives the real Chrome with mouse/keyboard
// through the normal web upload screens (no APIs, no tokens).
// Persistent profile keeps you logged in: run login() once, then postPack().

const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const PROFILE = path.join(app.getPath('userData'), 'uploader-profile');
const ERR_DIR = path.join(app.getPath('userData'), 'uploader-errors');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(1400 + Math.random() * 1600);

function launch(headless = false) {
  return chromium.launchPersistentContext(PROFILE, {
    channel: 'chrome',
    headless,
    viewport: { width: 1280, height: 900 },
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized'],
  });
}

async function humanType(page, text, delay = 18) {
  await page.keyboard.type(text, { delay });
}

async function clickFirst(page, selectors, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const sel of selectors) {
      try {
        const loc = page.locator(sel).first();
        if (await loc.count() && await loc.isVisible()) { await loc.click({ timeout: 3000 }); return sel; }
      } catch { /* keep trying */ }
    }
    await sleep(500);
  }
  throw new Error('Could not find element: ' + selectors.join(' | '));
}

async function waitFileInput(page, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const inputs = page.locator('input[type="file"]');
    if (await inputs.count()) return inputs.first();
    await sleep(400);
  }
  throw new Error('No file input found');
}

// After the final click, look for a success toast / confirmation text on the page.
async function verifyText(page, regexes, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    let body = '';
    try { body = await page.locator('body').innerText({ timeout: 1500 }); } catch { /* navigating */ }
    if (regexes.some((r) => r.test(body))) return true;
    await sleep(800);
  }
  return false;
}

const OK = (msg) => 'ok: ' + msg;
const UNVERIFIED = (msg) => 'review: ' + msg + ' (unverified — check the profile)';
const DRY = (msg) => 'dry: ' + msg + ' (stopped before final click)';

/* ---------------- platforms ---------------- */

async function instagram(page, pack, log, dry) {
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause();
  await clickFirst(page, ['svg[aria-label="New post"]', 'svg[aria-label="Create"]', 'a[href="/create/"]', 'div[role="button"]:has-text("Create")'], 15000);
  await sleep(1800);
  const input = await waitFileInput(page);
  await input.setInputFiles(pack.post);
  await sleep(3000);
  for (let i = 0; i < 2; i++) {
    const next = page.locator('button:has-text("Next"), button:has-text("Crop")').first();
    if (await next.count()) { try { await next.click({ timeout: 2500 }); await sleep(1600); } catch { /* optional step */ } }
  }
  const cap = page.locator('textarea[aria-label*="caption" i], div[contenteditable="true"]').first();
  await cap.click({ timeout: 10000 });
  await humanType(page, pack.caption.slice(0, 2200));
  await sleep(900);
  if (dry) return DRY('feed');
  await clickFirst(page, ['button:has-text("Share")', 'div[role="button"]:has-text("Share")'], 8000);
  const ok = await verifyText(page, [/your post has been shared/i, /post shared/i], 12000);
  if (!ok) return UNVERIFIED('feed');
  if (!pack.story) return OK('feed (verified)');
  try {
    await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
    await sleep(2500);
    await clickFirst(page, ['svg[aria-label="New post"]', 'svg[aria-label="Create"]'], 8000);
    await sleep(1500);
    const storyTab = page.locator('button:has-text("Story"), div[role="button"]:has-text("Story"), span:has-text("Story")').first();
    if (await storyTab.count() && await storyTab.isVisible()) {
      await storyTab.click(); await sleep(1400);
      await (await waitFileInput(page)).setInputFiles(pack.story);
      await sleep(3000);
      await clickFirst(page, ['button:has-text("Share")', 'button:has-text("Next")'], 8000);
      await sleep(3500);
      return UNVERIFIED('feed verified, check story');
    }
  } catch (e) { return UNVERIFIED('feed (story skipped — ' + e.message.slice(0, 60) + ')'); }
  return UNVERIFIED('feed (story not offered by web UI)');
}

async function facebook(page, pack, log, dry) {
  await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause();
  await clickFirst(page, ['div[role="button"]:has-text("What\'s on your mind")', 'span:has-text("What\'s on your mind")', 'div[aria-label*="mind" i]'], 15000);
  await sleep(2000);
  let attached = false;
  try {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 8000 }),
      page.locator('div[role="button"]:has-text("Photo/video"), div[aria-label="Photo/video"], span:has-text("Photo/video")').first().click(),
    ]);
    await chooser.setFiles(pack.post);
    attached = true;
  } catch { /* fall through to direct input */ }
  if (!attached) await (await waitFileInput(page)).setInputFiles(pack.post);
  await sleep(4000);
  const box = page.locator('div[contenteditable="true"]').last();
  await box.click({ timeout: 8000 });
  await sleep(600);
  await humanType(page, pack.caption.slice(0, 4000));
  await sleep(900);
  if (dry) return DRY('post');
  await clickFirst(page, ['div[aria-label="Post"]', 'div[role="button"]:has-text("Post")', 'span:has-text("Post")'], 10000);
  const ok = await verifyText(page, [/your post is now|post is live|your post was shared/i], 12000);
  return ok ? OK('post (verified)') : UNVERIFIED('post');
}

async function threads(page, pack, log, dry) {
  await page.goto('https://www.threads.net/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause();
  const box = page.locator('div[contenteditable="true"], [role="textbox"]').first();
  await box.click({ timeout: 15000 });
  await sleep(600);
  await humanType(page, pack.caption.slice(0, 480));
  try {
    await (await waitFileInput(page, 6000)).setInputFiles(pack.post);
    await sleep(3500);
  } catch { /* text-only thread if no media control */ }
  if (dry) return DRY('thread');
  await clickFirst(page, ['button:has-text("Post")', 'div[role="button"]:has-text("Post")'], 10000);
  const ok = await verifyText(page, [/your thread was posted|thread was posted/i], 10000);
  return ok ? OK('thread (verified)') : UNVERIFIED('thread');
}

async function xcom(page, pack, log, dry) {
  await page.goto('https://x.com/compose/post', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause();
  await page.waitForSelector('[data-testid="tweetTextarea_0"]', { timeout: 20000 });
  await page.locator('[data-testid="tweetTextarea_0"]').click();
  await sleep(500);
  await humanType(page, pack.caption.slice(0, 260));
  try {
    await page.setInputFiles('input[data-testid="fileInput"]', pack.post);
    await sleep(5000 + (fs.statSync(pack.post).size > 4e6 ? 8000 : 0));
  } catch { /* text-only tweet */ }
  if (dry) return DRY('post');
  await page.locator('button[data-testid="tweetButton"], button[data-testid="tweetButtonInline"]').last().click({ timeout: 8000 });
  const ok = await verifyText(page, [/your post was sent|post was sent/i], 10000);
  return ok ? OK('post (verified)') : UNVERIFIED('post');
}

async function snapchat(page, pack, log, dry) {
  await page.goto('https://web.snapchat.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause();
  await clickFirst(page, ['button:has-text("Story")', 'button:has-text("Create")', '[data-testid*="story" i]'], 10000);
  await sleep(2000);
  await (await waitFileInput(page)).setInputFiles(pack.story || pack.post);
  await sleep(4500);
  if (dry) return DRY('story');
  await clickFirst(page, ['button:has-text("Send")', 'button:has-text("Post")', 'button:has-text("Add to Story")'], 9000);
  await sleep(3500);
  return UNVERIFIED('story');
}

const PLATFORMS = [
  ['instagram', instagram],
  ['facebook', facebook],
  ['threads', threads],
  ['x', xcom],
  ['snapchat', snapchat],
];

/* ---------------- login helper ---------------- */
async function login(onProgress = () => {}) {
  const ctx = await launch(false);
  const pages = ctx.pages();
  const urls = [
    'https://www.instagram.com/',
    'https://www.facebook.com/',
    'https://www.threads.net/',
    'https://x.com/login',
    'https://web.snapchat.com/',
  ];
  onProgress('Opening login tabs — log in to each site, then close the window.');
  const first = pages[0] || await ctx.newPage();
  await first.goto(urls[0], { waitUntil: 'domcontentloaded' }).catch(() => {});
  for (const u of urls.slice(1)) {
    const p = await ctx.newPage();
    await p.goto(u, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
  await new Promise((res) => { ctx.on('close', res); setTimeout(() => {}, 1); });
  return { ok: true };
}

/* ---------------- main entry: post a pack everywhere ---------------- */
// opts: { platforms: ['instagram',...] | null, dry: bool }
async function postPack(pack, onProgress = () => {}, opts = {}) {
  const { platforms = null, dry = false } = opts;
  fs.mkdirSync(ERR_DIR, { recursive: true });
  const results = {};
  let ctx;
  try {
    ctx = await launch(false);
    const page = ctx.pages()[0] || await ctx.newPage();
    for (const [name, fn] of PLATFORMS) {
      if (platforms && !platforms.includes(name)) { results[name] = 'skipped'; continue; }
      onProgress(`${dry ? 'Testing' : 'Posting to'} ${name}…`);
      try {
        results[name] = await fn(page, pack, onProgress, dry);
        onProgress(`${name}: ${results[name]}`);
        await sleep(2500 + Math.random() * 2000); // human break between sites
      } catch (err) {
        const shot = path.join(ERR_DIR, `${name}-${Date.now()}.png`);
        try { await page.screenshot({ path: shot, fullPage: false }); } catch { /* ignore */ }
        results[name] = 'FAIL: ' + String(err.message || err).slice(0, 160) + ' (screenshot: ' + path.basename(shot) + ')';
        onProgress(`${name}: failed`);
      }
    }
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
  return results;
}

module.exports = { login, postPack, PLATFORMS };

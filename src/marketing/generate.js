#!/usr/bin/env node
// Store-screenshot generator for לץ המשפט (dev-only; src/marketing/ is excluded
// from both store packages by build-zip.js).
//
//   node marketing/generate.js                 # all screenshots → docs/screenshots/
//   node marketing/generate.js documents judge # just these
//   node marketing/generate.js --raw /tmp/x    # also dump the un-framed scenes
//
// How it works: each scene is a portal-shaped page built from the jsdom test
// fixtures (tests/fixtures/*) with fictional data (lib/data.js), served at a
// real Net HaMishpat URL through Playwright request interception — nothing is
// fetched from the court portal. The extension's REAL content scripts and
// toolbar.css are loaded in manifest order on top of it, with a chrome.* stub
// (lib/chrome-stub.js) seeded per scene. Popup/options are the real extension
// pages served from src/. The scene is then captured and placed in a branded
// 1280×800 frame (lib/frame.js), and the PNG is re-encoded as 24-bit RGB with
// no alpha channel (lib/png.js), which is what both stores ask for.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const server = require('./lib/server.js');
const { frameHtml } = require('./lib/frame.js');
const { toRgbPng, info } = require('./lib/png.js');
const { SCENES } = require('./lib/scenes.js');
const { manifest } = require('./lib/portal.js');

const OUT = path.join(server.SRC, '..', 'docs', 'screenshots');
const W = 1280, H = 800;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The panels' font stack is Rubik, Heebo, "Segoe UI", Arial — none of which
// ship on Linux. A typical user has neither Rubik nor Heebo installed (the
// extension loads no web fonts), so on Windows they see Segoe UI / Arial.
// Alias "Arial" to Arimo, Arial's metric-compatible open twin with Hebrew, so
// the panels render with the widths they really have. The frame's own
// marketing type (Heebo / Frank Ruhl Libre) is loaded by the frame page.
async function fontsCss(request) {
  try {
    const r = await request.get('https://fonts.googleapis.com/css2?family=Arimo:wght@400;700&display=block', { headers: { 'user-agent': UA } });
    if (!r.ok()) return '';
    return (await r.text()).replace(/font-family:\s*'Arimo'/g, "font-family: 'Arial'");
  } catch (e) {
    console.warn('  ! web fonts unavailable (offline?) — falling back to system fonts');
    return '';
  }
}

// The quick-locate fields' built-in placeholder ("למשל 39163-07-22", in
// case-open.js and popup.html) is a real-looking case number. Store images must
// show fictional data only, so swap it for the placeholder-pattern number the
// rest of the scenes use. Only the example digits change.
async function maskRealLookingExamples(page) {
  await page.evaluate(() => document.querySelectorAll('input[placeholder]').forEach((i) => {
    if (/39163/.test(i.placeholder)) i.placeholder = i.placeholder.replace(/39163-07-22/g, '12345-01-26');
  }));
}

async function main() {
  const args = process.argv.slice(2);
  let rawDir = null;
  const ri = args.indexOf('--raw');
  if (ri !== -1) { rawDir = path.resolve(args[ri + 1]); args.splice(ri, 2); fs.mkdirSync(rawDir, { recursive: true }); }
  const wanted = args.length ? SCENES.filter((s) => args.includes(s.name)) : SCENES;
  if (!wanted.length) { console.error('unknown scene; have: ' + SCENES.map((s) => s.name).join(', ')); process.exit(2); }

  const browser = await chromium.launch();
  const fonts = await fontsCss((await browser.newContext()).request);
  const messages = JSON.parse(fs.readFileSync(path.join(server.SRC, '_locales', 'he', 'messages.json'), 'utf8'));
  fs.mkdirSync(OUT, { recursive: true });

  for (const scene of wanted) {
    process.stdout.write('· ' + scene.name + ' … ');
    const shots = {};
    for (const shot of scene.shots || []) {
      const vp = shot.viewport || { width: 1160, height: 484 };
      const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', userAgent: UA });
      let current = null;
      const srv = await server.install(context, () => current);
      const built = shot.build({ fontsCss: fonts });
      current = built;
      await context.addInitScript((seed) => { window.__CD_SEED__ = seed; }, {
        store: built.store || {}, manifest, messages, tabUrl: built.tabUrl || null,
      });
      await context.addInitScript({ path: path.join(server.MK, 'lib', 'chrome-stub.js') });
      const page = await context.newPage();
      // Pin "today" so date-anchored UI (the judge calendar) is reproducible.
      if (built.clock) await page.clock.setFixedTime(new Date(built.clock));
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
      await page.goto(built.url, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      if (built.act) await built.act(page);
      await maskRealLookingExamples(page);
      await page.waitForTimeout(built.settle || 400);
      const buf = built.clip
        ? await page.locator(built.clip).screenshot()
        : await page.screenshot({ fullPage: false });
      shots[shot.key] = buf;
      if (shot.key === 'main' || shot.key === 'backdrop') shots.meta = { url: built.url };
      if (rawDir) fs.writeFileSync(path.join(rawDir, scene.name + '-' + shot.key + '.png'), buf);
      if (errors.length) console.warn('\n  ! page errors in ' + scene.name + '/' + shot.key + ':\n    ' + errors.join('\n    '));
      srv.release();
      await context.close();
    }

    // Frame it.
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.setContent(frameHtml(scene, shots, { version: manifest.version }), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(250);
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: W, height: H } });
    await context.close();
    const out = path.join(OUT, scene.file || (scene.name + '.png'));
    const rgb = toRgbPng(png);
    const hdr = info(rgb);
    if (hdr.width !== W || hdr.height !== H || hdr.depth !== 8 || hdr.color !== 2) throw new Error('bad output format: ' + JSON.stringify(hdr));
    fs.writeFileSync(out, rgb);
    console.log(path.relative(path.join(server.SRC, '..'), out));
  }
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });

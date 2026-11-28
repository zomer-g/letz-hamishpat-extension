// The branded 1280×800 frame every screenshot is composed in: brand line,
// Hebrew headline + subline + feature pills, and the captured scene inside a
// browser-window mock whose address bar shows the portal the scene ran on.
// Scenes with a popup capture show it as the toolbar popup, dropped from the
// window's top-left corner the way the browser opens it.

const fs = require('fs');
const path = require('path');
const { SRC } = require('./server.js');

const ICON = 'data:image/png;base64,' + fs.readFileSync(path.join(SRC, 'icons', '128.png')).toString('base64');
const FONTS = 'https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;700;800&family=Frank+Ruhl+Libre:wght@700;900&display=block';
const NOTE = 'צילום של התוסף עצמו · כל השמות ומספרי התיקים בדויים';

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const dataUrl = (b) => 'data:image/png;base64,' + b.toString('base64');

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;width:1280px;height:800px;overflow:hidden}
body{font-family:Heebo,Arial,sans-serif;color:#0f2d3d;direction:rtl;
  background:radial-gradient(1200px 600px at 85% -10%,#ffffff 0%,#eef3f7 55%,#e3eaf0 100%)}
.brand{position:absolute;top:22px;right:40px;display:flex;align-items:center;gap:12px}
.brand img{width:40px;height:40px;border-radius:10px;box-shadow:0 4px 12px rgba(15,45,61,.18)}
.brand b{font-size:20px;font-weight:800;color:#0f3a52}
.brand span{font-size:14px;color:#5b6b78}
.note{position:absolute;top:32px;left:40px;font-size:12.5px;color:#7a8794}
.head{position:absolute;top:82px;right:40px;left:40px}
h1{margin:0;font-size:40px;line-height:1.15;font-weight:800;color:#0b2f45;letter-spacing:-.3px}
.sub{margin:10px 0 0;font-size:18.5px;line-height:1.45;color:#3d5262;max-width:980px}
.pills{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}
.pill{background:#fff;border:1px solid #d3dde6;border-radius:999px;padding:5px 14px;font-size:14px;font-weight:600;color:#0f3a52;box-shadow:0 1px 2px rgba(15,45,61,.06)}
.pill.on{background:#0f4c68;border-color:#0f4c68;color:#fff}
.win{position:absolute;left:60px;width:1160px;border-radius:12px;overflow:hidden;background:#fff;
  box-shadow:0 24px 60px rgba(15,45,61,.22),0 2px 8px rgba(15,45,61,.10);border:1px solid #c9d4de}
.bar{height:36px;background:#e8edf2;border-bottom:1px solid #d0d9e2;display:flex;align-items:center;gap:10px;padding:0 14px;direction:ltr}
.dots i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px;background:#cfd7df}
.dots i:nth-child(1){background:#f26b5e}.dots i:nth-child(2){background:#f7be45}.dots i:nth-child(3){background:#5fc455}
.url{flex:1;height:24px;border-radius:12px;background:#fff;border:1px solid #d3dbe3;font:13px/22px Arial,sans-serif;color:#46525e;padding:0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.url b{color:#16232e;font-weight:600}
.ext{width:26px;height:26px;border-radius:7px;display:flex;align-items:center;justify-content:center}
.ext.on{background:#d6e3ee}
.ext img{width:18px;height:18px}
.scene{display:block}
.popup{position:absolute;border-radius:10px;overflow:hidden;box-shadow:0 18px 50px rgba(15,45,61,.32),0 2px 6px rgba(15,45,61,.18);border:1px solid #b9c6d2;background:#fff}
.popup img{display:block}
.callout{position:absolute;background:#0f4c68;color:#fff;border-radius:10px;padding:10px 14px;font-size:15px;font-weight:600;line-height:1.35;box-shadow:0 10px 28px rgba(15,45,61,.28);max-width:300px}
.callout small{display:block;font-weight:400;opacity:.85;font-size:13px;margin-top:2px}
/* side layout (popup scenes): copy on the right, browser + popup on the left */
.side .head{left:auto;width:560px;top:96px}
.side h1{font-size:38px}
.side .sub{font-size:18px}
.side .note{top:auto;bottom:22px;left:auto;right:40px}
.mini{position:absolute;left:40px;top:24px;width:620px;height:752px;border-radius:12px;overflow:hidden;background:#fff;
  box-shadow:0 24px 60px rgba(15,45,61,.22),0 2px 8px rgba(15,45,61,.10);border:1px solid #c9d4de}
.mini .back{width:620px;display:block;opacity:.55;filter:saturate(.7)}
.side .popup{left:auto}
.steps{margin:26px 0 0;padding:0;list-style:none;counter-reset:s;background:#fff;border:1px solid #dbe3ea;border-radius:14px;padding:6px 18px;box-shadow:0 4px 14px rgba(15,45,61,.06)}
.steps li{counter-increment:s;position:relative;padding:11px 40px 11px 0;font-size:16px;line-height:1.45;color:#2f4352;border-bottom:1px solid #edf1f5}
.steps li:last-child{border-bottom:0}
.steps li::before{content:counter(s);position:absolute;right:0;top:10px;width:26px;height:26px;border-radius:50%;background:#0f4c68;color:#fff;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center}
/* hero */
.hero-icon{position:absolute;top:70px;left:50%;transform:translateX(-50%);width:120px;height:120px;border-radius:28px;box-shadow:0 18px 40px rgba(15,58,82,.28)}
.hero-title{position:absolute;top:202px;width:100%;text-align:center;font-family:"Frank Ruhl Libre",serif;font-weight:900;font-size:60px;color:#0b2f45;margin:0}
.hero-sub{position:absolute;top:288px;width:100%;text-align:center;font-size:21px;color:#3d5262}
.grid{position:absolute;top:346px;right:70px;left:70px;display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.card{background:#fff;border:1px solid #dbe3ea;border-radius:14px;padding:14px 16px 13px;box-shadow:0 4px 14px rgba(15,45,61,.06);min-height:170px}
.card .ic{font-size:24px;line-height:1}
.card b{display:block;margin:8px 0 4px;font-size:16.5px;color:#0b2f45}
.card p{margin:0;font-size:13.8px;line-height:1.45;color:#4a5d6b}
.foot{position:absolute;bottom:20px;width:100%;text-align:center;font-size:14px;color:#5b6b78}
.foot b{color:#0f3a52}
`;

function brand() {
  return '<div class="brand"><img src="' + ICON + '"><b>לץ המשפט</b><span>· כלי עבודה לנט המשפט</span></div>';
}
function header(scene) {
  return brand() + '<div class="note">' + esc(NOTE) + '</div>' +
    '<div class="head"><h1>' + esc(scene.headline) + '</h1>' +
    (scene.sub ? '<p class="sub">' + esc(scene.sub) + '</p>' : '') +
    (scene.pills ? '<div class="pills">' + scene.pills.map((p, i) => '<span class="pill' + (i === 0 ? ' on' : '') + '">' + esc(p) + '</span>').join('') + '</div>' : '') +
    (scene.steps ? '<ol class="steps">' + scene.steps.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol>' : '') +
    '</div>';
}

function urlBar(url, extActive) {
  let host = '', rest = url || '';
  try { const u = new URL(url); host = u.host; rest = u.pathname; } catch (e) {}
  return '<div class="bar"><span class="dots"><i></i><i></i><i></i></span>' +
    '<div class="url">https://<b>' + esc(host) + '</b>' + esc(rest) + '</div>' +
    '<span class="ext' + (extActive ? ' on' : '') + '"><img src="' + ICON + '"></span></div>';
}

function heroHtml(scene) {
  return '<div class="note" style="top:28px">' + esc(scene.note || '') + '</div>' +
    '<img class="hero-icon" src="' + ICON + '">' +
    '<h1 class="hero-title">לץ המשפט</h1>' +
    '<div class="hero-sub">' + esc(scene.sub) + '</div>' +
    '<div class="grid">' + scene.cards.map((c) =>
      '<div class="card"><div class="ic">' + c.icon + '</div><b>' + esc(c.title) + '</b><p>' + esc(c.text) + '</p></div>').join('') + '</div>' +
    '<div class="foot">' + scene.foot + '</div>';
}

// scene.layout: { winTop, popupAt:{left,top}, callout:{...} }
function frameHtml(scene, shots) {
  let inner;
  let bodyClass = '';
  if (scene.hero) {
    inner = heroHtml(scene);
  } else if (scene.layout && scene.layout.side) {
    bodyClass = 'side';
    // The toolbar icon sits at the mini window's top-right; the popup hangs
    // from it, right-aligned, at its real (1:1) size.
    const popupRight = 1280 - (40 + 620) + 10;
    inner = header(scene) +
      '<div class="mini">' + urlBar(shots.meta && shots.meta.url, true) +
        (shots.backdrop ? '<img class="back" src="' + dataUrl(shots.backdrop) + '">' : '') + '</div>' +
      '<div class="popup" style="right:' + popupRight + 'px;top:' + (24 + 37) + 'px;max-height:' + (800 - 24 - 37 - 14) + 'px"><img src="' + dataUrl(shots.popup) + '"></div>';
  } else {
    const L = scene.layout || {};
    const top = L.winTop || 256;
    inner = header(scene) +
      '<div class="win" style="top:' + top + 'px">' + urlBar(scene.url || (shots.meta && shots.meta.url), !!shots.popup) +
        (shots.main ? '<img class="scene" src="' + dataUrl(shots.main) + '">' : '') + '</div>' +
      (shots.popup ? '<div class="popup" style="left:' + ((L.popupAt && L.popupAt.left) || 74) + 'px;top:' + (top + 36 + ((L.popupAt && L.popupAt.top) || 2)) + 'px"><img src="' + dataUrl(shots.popup) + '"></div>' : '') +
      (L.callout ? '<div class="callout" style="' + L.callout.style + '">' + esc(L.callout.text) + (L.callout.small ? '<small>' + esc(L.callout.small) + '</small>' : '') + '</div>' : '');
  }
  return '<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="' + FONTS + '"><style>' + CSS + '</style></head><body class="' + bodyClass + '">' + inner + '</body></html>';
}

module.exports = { frameHtml };

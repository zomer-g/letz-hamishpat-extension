// Request routing for the screenshot generator. Nothing here touches the real
// court portal: every request to *.court.gov.il is answered locally, either
// with the scene's fixture HTML, an extension file from src/, or (for anything
// the extension would fetch from the portal mid-run) left hanging/aborted per
// scene, so a screenshot can freeze a real in-progress UI state.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..');      // src/
const MK = path.join(__dirname, '..');             // src/marketing/
const EXT_ORIGIN = 'https://extension.screenshot.invalid'; // popup/options pages

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

function serveFile(route, abs) {
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(abs)] || 'application/octet-stream' }, body: fs.readFileSync(abs) });
}

// Resolve /__ext__/<path> to src/<path>, /__mk__/<path> to src/marketing/<path>,
// refusing anything that escapes those roots.
function localPath(pathname) {
  const m = pathname.match(/^\/(__ext__|__mk__)\/(.+)$/);
  if (!m) return null;
  const base = m[1] === '__ext__' ? SRC : MK;
  const abs = path.normalize(path.join(base, decodeURIComponent(m[2])));
  return abs.startsWith(base) ? abs : null;
}

// scene: { url, html, onPortalRequest?: 'hang' | 'abort' | (route, request, url) => … }
async function install(context, getScene) {
  const hung = [];
  await context.route(/^https:\/\/([a-z0-9-]+\.)?court\.gov\.il\//i, (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const local = localPath(u.pathname);
    if (local) return serveFile(route, local);
    const scene = getScene();
    if (scene && req.method() === 'GET' && req.isNavigationRequest() && u.href.split('#')[0] === scene.url) {
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: scene.html });
    }
    // Anything else the extension asks the portal for (postbacks, the viewer
    // WebMethod, keep-alive). Hanging keeps an in-flight UI state on screen.
    if (scene && typeof scene.onPortalRequest === 'function') return scene.onPortalRequest(route, req, u);
    if (scene && scene.onPortalRequest === 'hang') { hung.push(route); return undefined; }
    return route.abort();
  });
  await context.route(EXT_ORIGIN + '/**', (route) => {
    const u = new URL(route.request().url());
    const rel = u.pathname.replace(/^\/+/, '');
    const local = localPath(u.pathname) || path.normalize(path.join(SRC, rel));
    if (!local.startsWith(SRC)) return route.fulfill({ status: 403, body: '' });
    return serveFile(route, local);
  });
  return { release: () => hung.splice(0).forEach((r) => r.abort().catch(() => {})) };
}

module.exports = { install, SRC, MK, EXT_ORIGIN };

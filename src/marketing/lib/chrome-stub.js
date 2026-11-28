// Browser-side chrome.* stub for the screenshot generator. Injected with
// page.addInitScript BEFORE any extension script runs, so the content scripts,
// popup and options pages see a working chrome.storage / runtime / tabs API.
//
// Mirrors tests/helpers/env.js makeChrome() (same storage semantics), plus the
// few calls the popup/options pages make that the jsdom suite never needs.
// Seeded from window.__CD_SEED__ = { store: {...}, manifest: {...} }.
(function () {
  const seed = window.__CD_SEED__ || {};
  const store = JSON.parse(JSON.stringify(seed.store || {}));
  const changeListeners = [];
  const later = (fn) => setTimeout(fn, 0);
  function pick(keys) {
    const out = {};
    keys.forEach((k) => { if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k]; });
    return out;
  }
  function get(key, cb) {
    let out = {};
    if (key == null) out = Object.assign({}, store);
    else if (typeof key === 'string') out = pick([key]);
    else if (Array.isArray(key)) out = pick(key);
    else if (typeof key === 'object') out = Object.assign({}, key, pick(Object.keys(key)));
    out = JSON.parse(JSON.stringify(out));
    if (typeof cb === 'function') { later(() => cb(out)); return undefined; }
    return Promise.resolve(out);
  }
  function set(obj, cb) {
    const changes = {};
    Object.keys(obj).forEach((k) => { changes[k] = { oldValue: store[k], newValue: obj[k] }; store[k] = obj[k]; });
    later(() => changeListeners.forEach((fn) => { try { fn(changes, 'local'); } catch (e) {} }));
    if (typeof cb === 'function') { later(cb); return undefined; }
    return Promise.resolve();
  }
  function remove(key, cb) {
    (Array.isArray(key) ? key : [key]).forEach((k) => { delete store[k]; });
    if (typeof cb === 'function') { later(cb); return undefined; }
    return Promise.resolve();
  }
  const noopEvent = { addListener() {}, removeListener() {}, hasListener() { return false; } };
  const reply = (resp) => (msg, cb) => {
    if (typeof cb === 'function') { later(() => cb(resp)); return undefined; }
    return Promise.resolve(resp);
  };
  const chromeStub = {
    runtime: {
      id: 'screenshot-generator',
      lastError: null,
      getManifest: () => JSON.parse(JSON.stringify(seed.manifest || { version: '0.0.0' })),
      getURL: (p) => location.origin + '/__ext__/' + String(p).replace(/^\//, ''),
      sendMessage: reply({ ok: true }),
      openOptionsPage() {},
      onMessage: noopEvent,
    },
    storage: {
      local: { get, set, remove },
      onChanged: { addListener: (fn) => changeListeners.push(fn), removeListener() {} },
    },
    permissions: { request: (_o, cb) => (cb ? later(() => cb(true)) : Promise.resolve(true)), contains: (_o, cb) => (cb ? later(() => cb(true)) : Promise.resolve(true)) },
    identity: {},
    tabs: {
      create() {},
      query: (_q, cb) => { const t = [{ id: 1, url: seed.tabUrl || 'https://securesso.court.gov.il/Ngcs.Web.Secured/PersonalAreaPage.aspx' }]; if (cb) later(() => cb(t)); else return Promise.resolve(t); },
      sendMessage: (_id, _m, cb) => { if (cb) later(() => cb({ ok: true })); else return Promise.resolve({ ok: true }); },
    },
    i18n: { getMessage: (k) => (seed.messages && seed.messages[k] && seed.messages[k].message) || '', getUILanguage: () => 'he' },
  };
  try { Object.defineProperty(window, 'chrome', { value: chromeStub, writable: true, configurable: true }); }
  catch (e) { window.chrome = chromeStub; }
  window.__CD_STORE__ = store; // for the generator's own assertions
})();

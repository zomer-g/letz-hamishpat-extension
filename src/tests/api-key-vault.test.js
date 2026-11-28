// Tests for the encrypted personal-server API key (background/service-worker.js
// vault + shared/settings.js view + shared/api-key-field.js UI).
//
// The service worker is loaded for real into a vm sandbox with Node's WebCrypto
// (real AES-GCM, real non-extractable CryptoKey), a small in-memory IndexedDB,
// and the same chrome.storage stub the other suites use. The content-script
// side shares the SAME storage object, so "what a content script can read" is
// checked against exactly what the worker wrote.

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { webcrypto } = require('crypto');
const { EXT_ROOT, readScript, makeChrome, loadShared } = require('./helpers/env.js');

const EXT_ID = 'test-extension-id';
const EXT_BASE = 'chrome-extension://' + EXT_ID + '/';
const FROM_OPTIONS = { id: EXT_ID, url: EXT_BASE + 'options/options.html' };
const FROM_CONTENT = { id: EXT_ID, url: 'https://securesso.court.gov.il/Ngcs.Web.Secured/Decision/DecisionList.aspx', tab: { id: 3 } };
const KEY = 'sk-live-Zq81-secret-VALUE';

// Minimal IndexedDB: one versioned DB of named Map stores. Values are kept by
// reference (real IDB structured-clones; a CryptoKey survives either way).
function makeFakeIDB() {
  const dbs = {};
  const later = (fn) => setTimeout(fn, 0);
  return {
    wipe() { for (const k of Object.keys(dbs)) delete dbs[k]; },
    peek(name, store, id) { return dbs[name] && dbs[name][store] && dbs[name][store].get(id); },
    open(name) {
      const req = {};
      later(() => {
        const isNew = !dbs[name];
        if (isNew) dbs[name] = {};
        const db = dbs[name];
        const conn = {
          createObjectStore(n) { db[n] = new Map(); },
          close() {},
          transaction(n) {
            const tx = {};
            const st = db[n];
            const op = (fn) => { const r = {}; later(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); if (tx.oncomplete) tx.oncomplete(); }); return r; };
            tx.objectStore = () => ({ get: (k) => op(() => st.get(k)), put: (v, k) => op(() => { st.set(k, v); return k; }) });
            return tx;
          },
        };
        req.result = conn;
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };
}

// Load the real service worker. Returns helpers to send it messages and to
// inspect what it fetched / logged.
function loadWorker(store, opts) {
  opts = opts || {};
  const chrome = makeChrome(store);
  let listener = null;
  chrome.runtime.onMessage = { addListener: (fn) => { listener = fn; } };
  chrome.runtime.getURL = (p) => EXT_BASE + (p || '');
  chrome.storage.session = { get: (_k, cb) => cb({}), set: (_o, cb) => cb && cb() };
  const fetches = [];
  const logs = [];
  const logAll = (...a) => logs.push(a.map(String).join(' '));
  const idb = opts.idb === undefined ? makeFakeIDB() : opts.idb;
  const sandbox = {
    chrome, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, URL, URLSearchParams,
    FormData, Blob, setTimeout, clearTimeout,
    console: { log: logAll, info: logAll, warn: logAll, error: logAll, debug: logAll },
    fetch: opts.fetch || (async (url, init) => { fetches.push({ url, init }); return { ok: true, status: 200 }; }),
  };
  if (idb) sandbox.indexedDB = idb;
  sandbox.self = sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readScript('background/service-worker.js'), sandbox, { filename: 'service-worker.js' });
  function send(msg, sender) {
    return new Promise((resolve) => { listener(msg, sender || FROM_OPTIONS, resolve); });
  }
  return { send, fetches, logs, idb, sandbox, ready: () => vm.runInContext('_migrationReady', sandbox) };
}

const flat = (o) => JSON.stringify(o);

async function run(t) {
  t.section('api key: save → encrypted at rest, never plain text, never in cd_settings');
  {
    const store = { cd_settings: { destinations: { server: true }, server: { endpoint: 'https://srv.example/intake' } } };
    const sw = loadWorker(store);
    await sw.ready();
    const r = await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    t.eq('apiKeySet ok', r.ok, true);
    t.ok('response does not echo the key', !flat(r).includes(KEY));
    const rec = store.cd_api_secrets && store.cd_api_secrets.documents;
    t.ok('ciphertext + IV stored under cd_api_secrets', !!(rec && rec.ct && rec.iv));
    t.ok('plain text appears NOWHERE in chrome.storage.local', !flat(store).includes(KEY));
    t.ok('cd_settings carries no apiKey', !flat(store.cd_settings).includes('apiKey'));
    t.ok('cd_settings carries no ciphertext', !flat(store.cd_settings).includes(rec.ct));
    t.eq('non-secret state = set', store.cd_api_key_state.documents, 'set');
    const ck = sw.idb.peek('cd_vault', 'keys', 'api-key-aes-gcm-v1');
    t.ok('vault key lives in IndexedDB', !!ck);
    t.eq('vault key is NOT extractable', ck && ck.extractable, false);
    t.eq('vault key is AES-GCM', ck && ck.algorithm && ck.algorithm.name, 'AES-GCM');
    let exported = true;
    try { await webcrypto.subtle.exportKey('raw', ck); } catch (e) { exported = false; }
    t.ok('exportKey on the vault key is refused', !exported);
    t.eq('IV is 96-bit', Buffer.from(rec.iv, 'base64').length, 12);

    // Round trip through the only consumer: an upload.
    const up = await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x'), meta: { caseId: '1' } }, FROM_CONTENT);
    t.eq('upload ok', up.ok, true);
    t.eq('decrypted key sent as X-API-Key', sw.fetches[0] && sw.fetches[0].init.headers['X-API-Key'], KEY);
    t.ok('upload response does not carry the key', !flat(up).includes(KEY));
  }

  t.section('api key: a fresh random IV on every save');
  {
    const store = { cd_settings: {} };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const a = Object.assign({}, store.cd_api_secrets.documents);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const b = store.cd_api_secrets.documents;
    t.ok('IV differs between two saves of the same key', a.iv !== b.iv);
    t.ok('ciphertext differs too', a.ct !== b.ct);
  }

  t.section('api key: upload uses the STORED endpoint, not the one in the message');
  {
    const store = { cd_settings: { server: { endpoint: 'https://srv.example/intake' } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    await sw.send({ type: 'cd/uploadServer', profile: 'documents', endpoint: 'https://evil.example/', apiKey: 'ignored', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('fetched the saved endpoint', sw.fetches[0] && sw.fetches[0].url, 'https://srv.example/intake');
    t.eq('message apiKey ignored', sw.fetches[0] && sw.fetches[0].init.headers['X-API-Key'], KEY);
  }

  t.section('api key: profiles are separate and bound to their slot');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' }, hearings: { server: { endpoint: 'https://h.example/' } } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: 'doc-key-1' });
    await sw.send({ type: 'cd/apiKeySet', profile: 'hearings', apiKey: 'hear-key-2' });
    await sw.send({ type: 'cd/uploadServer', profile: 'hearings', filename: 'h.csv', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('hearings upload → hearings endpoint', sw.fetches[0].url, 'https://h.example/');
    t.eq('hearings upload → hearings key', sw.fetches[0].init.headers['X-API-Key'], 'hear-key-2');
    // Replay the documents ciphertext into the hearings slot: AAD must reject it.
    store.cd_api_secrets.hearings = Object.assign({}, store.cd_api_secrets.documents);
    const r = await sw.send({ type: 'cd/uploadServer', profile: 'hearings', filename: 'h.csv', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('swapped ciphertext does not decrypt (AAD bound to profile)', r.code, 'API_KEY_LOST');
    t.eq('no second fetch was made with a wrong key', sw.fetches.length, 1);
  }

  t.section('api key: migration from a plain-text key in cd_settings');
  {
    const store = { cd_settings: {
      server: { endpoint: 'https://d.example/', apiKey: 'legacy-doc-123' },
      hearings: { server: { endpoint: 'https://h.example/', apiKey: '' } },
      documentFormat: 'doc',
    } };
    const sw = loadWorker(store);
    await sw.ready();
    t.ok('plaintext removed from cd_settings (documents)', !('apiKey' in store.cd_settings.server));
    t.ok('empty legacy field removed too (hearings)', !('apiKey' in store.cd_settings.hearings.server));
    t.ok('legacy value appears nowhere in storage', !flat(store).includes('legacy-doc-123'));
    t.eq('unrelated settings untouched', store.cd_settings.documentFormat, 'doc');
    t.eq('endpoint untouched', store.cd_settings.server.endpoint, 'https://d.example/');
    t.eq('state = set', store.cd_api_key_state.documents, 'set');
    t.ok('no hearings secret invented', !store.cd_api_secrets.hearings);
    await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('migrated key decrypts and is used', sw.fetches[0].init.headers['X-API-Key'], 'legacy-doc-123');

    // Idempotent: a second worker start finds nothing to do and keeps the key.
    const sw2 = loadWorker(store, { idb: sw.idb });
    const m = await vm.runInContext('migrateLegacyApiKeys()', sw2.sandbox);
    t.eq('re-run migrates nothing', m.migrated.length, 0);
    await sw2.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('key still usable after a worker restart', sw2.fetches[0].init.headers['X-API-Key'], 'legacy-doc-123');
  }

  t.section('api key: plaintext written back after migration is migrated again');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' } } };
    const sw = loadWorker(store);
    await sw.ready();
    // e.g. a content script that read cd_settings just before the migration
    await new Promise((res) => sw.sandbox.chrome.storage.local.set({ cd_settings: { server: { endpoint: 'https://d.example/', apiKey: 'late-key-9' } } }, res));
    await new Promise((r) => setTimeout(r, 50));
    await vm.runInContext('_secretsQueue', sw.sandbox);
    t.ok('resurrected plaintext removed', !flat(store.cd_settings).includes('late-key-9'));
    t.eq('…and encrypted', store.cd_api_key_state.documents, 'set');
  }

  t.section('api key: migration without IndexedDB keeps the key, logs no value');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/', apiKey: 'keep-me-777' } } };
    const sw = loadWorker(store, { idb: null });
    await sw.ready();
    t.eq('plaintext NOT deleted when encryption failed', store.cd_settings.server.apiKey, 'keep-me-777');
    t.ok('no ciphertext written', !(store.cd_api_secrets && store.cd_api_secrets.documents));
    t.ok('an error was logged', sw.logs.some((l) => /migration failed/.test(l)));
    t.ok('the log never contains the key', !sw.logs.some((l) => l.includes('keep-me-777')));
    await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('uploads keep working with the kept key', sw.fetches[0] && sw.fetches[0].init.headers['X-API-Key'], 'keep-me-777');
    const r = await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: 'new-key' });
    t.eq('a NEW key is refused rather than stored in plain text', r.code, 'VAULT_UNAVAILABLE');
    t.ok('…and not written anywhere', !flat(store).includes('new-key'));
  }

  t.section('api key: content scripts never receive the key');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const CD = loadShared(['shared/settings.js'], store); // content-script view, same storage
    const s = await CD.getSettings();
    t.eq('hasApiKey flag exposed', s.server.hasApiKey, true);
    t.eq('apiKeyLost false', s.server.apiKeyLost, false);
    t.ok('getSettings result has no key', !flat(s).includes(KEY));
    t.ok('getSettings result has no ciphertext', !flat(s).includes(store.cd_api_secrets.documents.ct));
    t.ok('no apiKey field at all', !('apiKey' in s.server) && !('apiKey' in s.hearings.server));
    const prof = CD.getProfile(s, 'documents');
    t.eq('getProfile carries only the flag', prof.server.hasApiKey, true);

    // saveSettings can't be used to plant a key, nor persist the derived flags.
    const saved = await CD.saveSettings({ server: { apiKey: 'planted', hasApiKey: true } });
    t.ok('patch apiKey dropped', !flat(store).includes('planted'));
    t.ok('derived flags not persisted', !flat(store.cd_settings).includes('hasApiKey'));
    t.ok('save result has no key', !flat(saved).includes(KEY));

    // Key management is refused from a content script.
    const a = await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: 'x' }, FROM_CONTENT);
    t.eq('apiKeySet from content script → forbidden', a.error, 'forbidden');
    const c = await sw.send({ type: 'cd/apiKeyClear', profile: 'documents' }, FROM_CONTENT);
    t.eq('apiKeyClear from content script → forbidden', c.error, 'forbidden');
    const ts = await sw.send({ type: 'cd/testServer', profile: 'documents', endpoint: 'https://evil.example/' }, FROM_CONTENT);
    t.eq('testServer from content script → forbidden', ts.error, 'forbidden');
    t.eq('state unchanged by the refused calls', store.cd_api_key_state.documents, 'set');

    // No content script source mentions the key any more.
    const dir = path.join(EXT_ROOT, 'content');
    const hits = [];
    (function walk(d) {
      for (const n of fs.readdirSync(d)) {
        const p = path.join(d, n);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.js$/.test(n) && /apiKey/.test(fs.readFileSync(p, 'utf8'))) hits.push(n);
      }
    })(dir);
    t.deepEq('no content script references apiKey', hits, []);
  }

  t.section('api key: pre-migration plaintext is hidden from content scripts and not destroyed by their saves');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/', apiKey: 'pre-mig-5' } } };
    const CD = loadShared(['shared/settings.js'], store);
    const s = await CD.getSettings();
    t.ok('legacy key not returned', !flat(s).includes('pre-mig-5'));
    t.eq('…but reported as configured', s.server.hasApiKey, true);
    await CD.saveSettings({ documentFormat: 'doc' });
    t.eq('unrelated save keeps the legacy value for the worker to migrate', store.cd_settings.server.apiKey, 'pre-mig-5');
  }

  t.section('api key: never in error messages');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' } } };
    const sw = loadWorker(store, { fetch: async (_u, init) => { throw new TypeError('bad header value "' + ((init.headers && init.headers['X-API-Key']) || '') + '"'); } });
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const up = await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('upload failure reported', up.ok, false);
    t.ok('upload error is redacted', !flat(up).includes(KEY) && /redacted/.test(up.error));
    const ts = await sw.send({ type: 'cd/testServer', profile: 'documents', endpoint: 'https://d.example/x' });
    t.eq('test failure reported', ts.ok, false);
    t.ok('test error is redacted', !flat(ts).includes(KEY));
    const bad = await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: 'מפתח-עברי' });
    t.eq('invalid key rejected', bad.ok, false);
    t.ok('validation error does not quote the input', !flat(bad).includes('מפתח-עברי'));
    t.ok('nothing logged with the key', !sw.logs.some((l) => l.includes(KEY)));
  }

  t.section('api key: vault key missing (user cleared data) → clear "re-enter" state, no crash');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' }, hearings: { server: { endpoint: 'https://h.example/' } } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    await sw.send({ type: 'cd/apiKeySet', profile: 'hearings', apiKey: 'hear-2' });
    sw.idb.wipe(); // IndexedDB cleared, ciphertext still in chrome.storage.local
    const up = await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('upload fails with API_KEY_LOST', up.code, 'API_KEY_LOST');
    t.ok('message tells the user to re-enter the key', /להזין את המפתח מחדש/.test(up.error));
    t.eq('nothing was sent without the key', sw.fetches.length, 0);
    t.eq('slot marked lost', store.cd_api_key_state.documents, 'lost');
    t.ok('dead ciphertext dropped', !store.cd_api_secrets.documents.ct);
    const CD = loadShared(['shared/settings.js'], store);
    const s = await CD.getSettings();
    t.eq('settings: apiKeyLost', s.server.apiKeyLost, true);
    t.eq('settings: hasApiKey false', s.server.hasApiKey, false);
    const other = await sw.send({ type: 'cd/openOptions' });
    t.eq('worker still answers other messages', other.ok, true);
    // Re-entering creates a new vault key; the other profile's old ciphertext
    // is now known-dead and is marked lost too.
    const r = await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: 'fresh-key' });
    t.eq('re-entered key saved', r.ok, true);
    t.eq('documents back to set', store.cd_api_key_state.documents, 'set');
    t.eq('hearings (old vault key) marked lost', store.cd_api_key_state.hearings, 'lost');
    await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.eq('upload works again with the new key', sw.fetches[0] && sw.fetches[0].init.headers['X-API-Key'], 'fresh-key');
  }

  t.section('api key: delete');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const r = await sw.send({ type: 'cd/apiKeyClear', profile: 'documents' });
    t.eq('clear ok', r.ok, true);
    t.ok('ciphertext removed', !store.cd_api_secrets.documents);
    t.ok('state removed', !store.cd_api_key_state.documents);
    await sw.send({ type: 'cd/uploadServer', profile: 'documents', filename: 'a.pdf', bytesB64: btoa('x') }, FROM_CONTENT);
    t.ok('upload after delete sends no key header', !('X-API-Key' in sw.fetches[0].init.headers));
  }

  t.section('api key: connection test sends the stored key only to the saved origin');
  {
    const store = { cd_settings: { server: { endpoint: 'https://d.example/intake' } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const a = await sw.send({ type: 'cd/testServer', profile: 'documents', endpoint: 'https://d.example/other' });
    t.eq('same origin → key included', a.keyIncluded, true);
    t.eq('…in the header', sw.fetches[0].init.headers['X-API-Key'], KEY);
    const b = await sw.send({ type: 'cd/testServer', profile: 'documents', endpoint: 'https://typo.example/intake' });
    t.eq('other origin → key NOT included', b.keyIncluded, false);
    t.ok('…no header', !('X-API-Key' in sw.fetches[1].init.headers));
    const c = await sw.send({ type: 'cd/testServer', profile: 'documents', endpoint: 'https://new.example/', apiKey: 'typed-unsaved' });
    t.eq('a typed (unsaved) key is used for the test', sw.fetches[2].init.headers['X-API-Key'], 'typed-unsaved');
    t.ok('…and is not stored', !flat(store).includes('typed-unsaved'));
    t.ok('test responses never carry a key', ![a, b, c].some((x) => flat(x).includes(KEY)));
  }

  t.section('api key: never synced, never exported');
  {
    const offenders = [];
    (function walk(d) {
      for (const n of fs.readdirSync(d)) {
        if (n === 'node_modules' || n === 'tests' || n === 'vendor' || n === 'dist') continue;
        const p = path.join(d, n);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.js$/.test(n) && /storage\.sync/.test(fs.readFileSync(p, 'utf8'))) offenders.push(path.relative(EXT_ROOT, p));
      }
    })(EXT_ROOT);
    t.deepEq('no source file uses chrome.storage.sync', offenders, []);
    // getSettings() is the one serialisable view of the settings (what any
    // export/backup would be built from): it must hold neither key nor ciphertext.
    const store = { cd_settings: { server: { endpoint: 'https://d.example/' } } };
    const sw = loadWorker(store);
    await sw.send({ type: 'cd/apiKeySet', profile: 'documents', apiKey: KEY });
    const CD = loadShared(['shared/settings.js'], store);
    const dump = flat(await CD.getSettings());
    t.ok('settings view excludes key and ciphertext', !dump.includes(KEY) && !dump.includes(store.cd_api_secrets.documents.ct) && !dump.includes('cd_api_secrets'));
    t.ok('stripSecrets removes key fields', !flat(CD.stripSecrets({ server: { apiKey: 'z' }, hearings: { server: { apiKey: 'z' } } })).includes('"z"'));
  }

  t.section('api key: settings page shows the field masked and never fills in the key');
  {
    const html = fs.readFileSync(path.join(EXT_ROOT, 'popup', 'popup.html'), 'utf8');
    const load = (store) => {
      const dom = new JSDOM(html, { url: EXT_BASE + 'popup/popup.html', runScripts: 'outside-only' });
      const w = dom.window;
      const sent = [];
      w.chrome = makeChrome(store);
      w.chrome.tabs = { query: (_q, cb) => cb([]), sendMessage: () => {}, create: () => {} };
      w.chrome.runtime.sendMessage = (m, cb) => { sent.push(m); if (cb) cb({ ok: true }); };
      w.confirm = () => true;
      ['shared/settings.js', 'shared/api-key-field.js', 'shared/case-locator.js', 'shared/csv.js', 'popup/popup.js'].forEach((rel) => w.eval(readScript(rel)));
      return { w, d: w.document, sent };
    };
    const tick = () => new Promise((r) => setTimeout(r, 10));

    const a = load({ cd_settings: { server: { endpoint: 'https://d.example/' } }, cd_api_key_state: { documents: 'set' }, cd_api_secrets: { documents: { v: 1, iv: 'SVYx', ct: 'Q1Qx' } } });
    await tick();
    t.eq('stored key → masked row shown', a.d.getElementById('api-key-saved').style.display, '');
    t.eq('…input hidden', a.d.getElementById('api-key').style.display, 'none');
    t.eq('…input empty', a.d.getElementById('api-key').value, '');
    t.ok('ciphertext not in the DOM', !a.d.documentElement.outerHTML.includes('Q1Qx'));
    a.d.getElementById('api-key-replace').click();
    t.eq('"החלף מפתח" reveals an empty input', a.d.getElementById('api-key').style.display, '');
    a.d.getElementById('api-key').value = 'replacement-1';
    a.d.getElementById('api-save').click();
    await tick(); await tick();
    const setMsg = a.sent.find((m) => m.type === 'cd/apiKeySet');
    t.ok('save sends the new key to the worker', !!setMsg && setMsg.apiKey === 'replacement-1' && setMsg.profile === 'documents');
    t.eq('input cleared after save', a.d.getElementById('api-key').value, '');
    a.d.getElementById('api-key-delete').click();
    await tick();
    t.ok('"מחק מפתח" asks the worker to clear', a.sent.some((m) => m.type === 'cd/apiKeyClear' && m.profile === 'documents'));

    const b = load({ cd_settings: {}, cd_api_key_state: { documents: 'lost' } });
    await tick();
    const note = b.d.getElementById('api-key-note');
    t.eq('lost key → warning shown', note.style.display, '');
    t.ok('…telling the user to re-enter it', /להזין אותו מחדש/.test(note.textContent));
    t.eq('…and the input is offered', b.d.getElementById('api-key').style.display, '');
  }
}

module.exports = { run };

// shared/api-key-field.js — the masked "personal server API key" field used by
// the options page and the popup (extension pages only; never a content script).
//
// The stored key is never sent back to the page. The page only knows the
// flags CD.getSettings() exposes (server.hasApiKey / server.apiKeyLost) and
// can ask the service worker to replace or delete the key:
//   • a key is stored  → "•••••••• מפתח שמור" + [החלף מפתח] [מחק מפתח];
//   • no key / lost    → an empty password input (plus a warning when lost).
// A newly typed key goes to the worker once (cd/apiKeySet), is encrypted
// there, and the input is cleared right after.

(function (root) {
  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(resp || { ok: false, error: 'no response' });
        });
      } catch (e) { resolve({ ok: false, error: 'שגיאת תקשורת עם התוסף' }); }
    });
  }

  function apiKeySet(profile, apiKey) { return send({ type: 'cd/apiKeySet', profile, apiKey }); }
  function apiKeyClear(profile) { return send({ type: 'cd/apiKeyClear', profile }); }

  // els: { savedRow, input, replaceBtn, deleteBtn, note }
  // opts: { profile: () => 'documents'|'hearings', onChanged: () => void,
  //         confirm: (text) => bool }
  function bindApiKeyField(els, opts) {
    let editing = false;
    let last = { hasApiKey: false, apiKeyLost: false };
    const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };

    function render(server) {
      last = { hasApiKey: !!(server && server.hasApiKey), apiKeyLost: !!(server && server.apiKeyLost) };
      if (els.input) els.input.value = '';
      editing = !last.hasApiKey;
      show(els.savedRow, last.hasApiKey);
      show(els.input, editing);
      if (els.input) els.input.placeholder = last.hasApiKey ? 'מפתח חדש (יחליף את השמור)' : 'הדבק כאן את המפתח';
      if (els.note) {
        els.note.textContent = last.apiKeyLost
          ? '⚠ לא ניתן לפענח את המפתח השמור (ייתכן שנתוני התוסף נוקו). יש להזין אותו מחדש.'
          : '';
        els.note.style.display = last.apiKeyLost ? '' : 'none';
      }
    }

    if (els.replaceBtn) els.replaceBtn.addEventListener('click', () => {
      editing = true;
      show(els.input, true);
      if (els.input) { els.input.value = ''; els.input.focus(); }
    });

    if (els.deleteBtn) els.deleteBtn.addEventListener('click', async () => {
      const ask = (opts && opts.confirm) || ((t) => root.confirm(t));
      if (!ask('למחוק את מפתח ה-API השמור?')) return;
      const r = await apiKeyClear(opts.profile());
      if (opts.onChanged) opts.onChanged(r);
    });

    // The key typed into the field, or '' when the user isn't replacing it.
    function pendingKey() { return editing && els.input ? els.input.value.trim() : ''; }

    // Save the pending key, if any. Resolves to { ok, changed, error? }.
    async function commit() {
      const key = pendingKey();
      if (!key) return { ok: true, changed: false };
      const r = await apiKeySet(opts.profile(), key);
      if (els.input) els.input.value = ''; // don't keep it in the DOM either way
      return { ok: !!(r && r.ok), changed: !!(r && r.ok), error: r && r.error };
    }

    return { render, pendingKey, commit };
  }

  root.CD = root.CD || {};
  root.CD.apiKeySet = apiKeySet;
  root.CD.apiKeyClear = apiKeyClear;
  root.CD.bindApiKeyField = bindApiKeyField;
})(typeof self !== 'undefined' ? self : globalThis);

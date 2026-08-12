// list-panel.js — Net HaMishpat bulk document downloader.
//
// Runs on document-list pages under /Ngcs.Web.Secured/*. Renders a selection
// panel; on "download" it fetches every selected document AS A PDF and packs
// them all into a SINGLE ZIP (plus an index.csv) — one browser download, no
// per-file approval, no extra tabs.
//
// How a single document becomes a PDF, entirely from this tab:
//   1. POST the site's own __doPostBack("_ctl0:btnDocument", "<docId>&<flag>")
//      with the page's hidden fields. The HTML response embeds the Olive
//      viewer URL: ...NGCSViewerPage.aspx?DocumentNumber=<32-hex GUID>.
//   2. Extract that DocumentNumber and POST it to
//      NGCSViewerPage.aspx/GetAllImages — the same endpoint the Python scraper
//      uses (court_downloader.py fetch_images_via_browser). It returns the
//      page images as "<img src='data:image/.png;base64,…'>" strings.
//   3. Decode the images and lay them into a PDF with jsPDF.
//   4. zip.file(name, pdfBytes). After all docs: one zip.generateAsync download.

(function () {
  const w = window;
  const path = location.pathname;
  try { document.documentElement.setAttribute('data-cd-listpanel', '1'); } catch (e) {}

  if (/\/Viewer\/NGCSViewerPage\.aspx/i.test(path)) return; // not a list page

  const CD = w.CD || {};
  const adapter = CD.adapters && CD.adapters['net-court'];
  // Via the shim, not off `window` — on Firefox jsPDF lands on the content
  // script's sandbox global instead (see shared/browser-compat.js).
  const vendor = CD.vendorGlobal || ((n) => w[n]);
  const JSZip = vendor('JSZip');
  const jspdfNs = vendor('jspdf');
  const JsPDF = (jspdfNs && jspdfNs.jsPDF) || vendor('jsPDF');

  if (!adapter) return;
  if (!adapter.matches(location, document)) return;

  // If this is actually a hearings tab (מועדי דיון / יומן דיונים), the
  // hearings adapter will claim the page and the hearings-panel will mount.
  // We bail so the two panels don't fight over the same grid container.
  const hearingsAdapter = CD.adapters && CD.adapters['net-court-hearings'];
  if (hearingsAdapter && hearingsAdapter.detectMode(document)) return;

  const state = { items: [], selected: new Set(), busy: false, cancel: false, els: {}, obs: null, raf: false, settings: null, recipe: null, docFormat: 'pdf', lastClickRowIndex: null, wordSlowIndex: false, nameByTitle: false, defenseMode: false, sessionLost: false };

  // Word download is processed IN-PAGE in batches of ≤5 (the site's limit); its
  // postback is a partial/AJAX one (no reload), so we clear + re-tick per batch.
  const WORD_JOB_KEY = 'cd_word_job'; // legacy key — cleared on load for cleanliness
  const WORD_BATCH = 5;
  // Net HaMishpat rate-limits rapid per-request bursts. The PDF (per-document)
  // path makes ~2 requests/doc, so large case files trip the limit mid-run.
  // A light delay between docs keeps us under it; retry-with-backoff recovers a
  // doc that was refused transiently.
  // Patient pace: per-document downloads (PDF and "Word with index") must stay
  // under Net HaMishpat's burst rate-limit, which otherwise blocks the session
  // mid-run for a long cooldown. ~1.5s between docs keeps a 160-doc run flowing.
  const PDF_THROTTLE_MS = 1500;
  const PDF_MAX_RETRY = 4;
  // After a pass, docs the server refused (burst cap) are retried in cleanup
  // passes — but only after a long cooldown, because the cap's block lasts
  // minutes (short in-doc retries can't outlast it).
  const CLEANUP_COOLDOWN_S = 120;
  const CLEANUP_MAX_PASSES = 8;

  // Every request to the portal gets a deadline. Without one, a run could hang
  // FOREVER: once Net HaMishpat's burst limit engages it can accept the
  // connection and simply never answer, and `await fetch()` has no timeout of
  // its own — so the loop stopped mid-document with the panel stuck on "בטל"
  // and no way to start anything else. Reported live on a 66-document run that
  // downloaded 64 and then never came back. An abort throws, which the retry
  // and cleanup logic already knows how to handle.
  const NET_TIMEOUT_MS = 60000;
  async function fetchT(url, opts, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || NET_TIMEOUT_MS);
    try {
      return await fetch(url, Object.assign({}, opts || {}, { signal: ctl.signal }));
    } catch (e) {
      // Give the caller something it can report instead of a bare DOMException.
      if (e && e.name === 'AbortError') throw new Error('הבקשה לנט המשפט נתקעה (פסק זמן)');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // ── panel ────────────────────────────────────────────────────────────
  initListPanel();

  function initListPanel() {
    try { sessionStorage.removeItem(WORD_JOB_KEY); } catch (e) {} // drop any stale reload-era job
    state.items = adapter.listAllItems(document);
    mountPanel();
    syncRows();
    // Load destination settings (async) and reflect in the panel.
    if (w.CD && w.CD.getSettings) {
      w.CD.getSettings().then((s) => { state.settings = s; state.docFormat = (s && s.documentFormat) || 'pdf'; state.wordSlowIndex = !!(s && s.wordSlowIndex); state.nameByTitle = !!(s && s.nameByTitle); state.defenseMode = !!(s && s.defenseMode); renderDestChips(); renderFormatToggle(); });
    }
    // Live-update chips when settings change in the popup/options.
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.cd_settings && w.CD && w.CD.getSettings) {
          w.CD.getSettings().then((s) => { state.settings = s; state.docFormat = (s && s.documentFormat) || 'pdf'; state.wordSlowIndex = !!(s && s.wordSlowIndex); state.nameByTitle = !!(s && s.nameByTitle); state.defenseMode = !!(s && s.defenseMode); renderDestChips(); renderFormatToggle(); });
        }
      });
    } catch (e) {}
    const grid =
      document.querySelector('[id$="Grid"] .ag-root-wrapper') ||
      document.querySelector('.ag-root-wrapper') ||
      document.querySelector('[role="grid"]');
    if (grid) {
      state.obs = new MutationObserver(() => {
        if (state.raf) return;
        state.raf = true;
        requestAnimationFrame(() => { state.raf = false; state.items = adapter.listAllItems(document); syncRows(); });
      });
      state.obs.observe(grid, { childList: true, subtree: true });
    }
  }

  function mountPanel() {
    if (document.querySelector('.cd-panel')) { bindPanel(document.querySelector('.cd-panel')); return; }
    const panel = document.createElement('div');
    panel.className = 'cd-panel';
    panel.dir = 'rtl';
    panel.setAttribute('data-cd-ver', 'batch-1');
    panel.innerHTML =
      '<div class="cd-panel__bar">' +
        '<div class="cd-panel__title">📥 הורדת מסמכים' +
          '<span class="cd-panel__count" data-cd="total">' + state.items.length + ' מסמכים</span>' +
        '</div>' +
        '<span data-cd="dests"></span>' +
        '<span data-cd="fmt"></span>' +
        '<div class="cd-panel__actions">' +
          '<button type="button" class="cd-panel__btn cd-panel__btn--ghost" data-action="all" title="סימון הכל">סמן הכל</button>' +
          '<button type="button" class="cd-panel__btn cd-panel__btn--ghost" data-action="clear">ניקוי</button>' +
          '<button type="button" class="cd-panel__btn cd-panel__btn--primary" data-action="download" disabled>' +
            'הורדה <span class="cd-panel__count" data-cd="count">0</span></button>' +
          '<button type="button" class="cd-panel__btn cd-panel__gear" data-action="settings" title="הגדרות">⚙</button>' +
        '</div>' +
        '<button type="button" class="cd-panel__btn cd-panel__close" data-action="close" aria-label="הסתרה">×</button>' +
      '</div>' +
      '<div class="cd-panel__status idle" data-cd="status">' +
        'ניתן לסמן מסמכים וללחוץ "הורדה". המסמכים הנבחרים יישלחו ליעדים שהוגדרו (כברירת מחדל: ZIP למחשב) — בלי לאשר כל קובץ בנפרד.' +
      '</div>';
    const gridRoot = document.querySelector('[id$="Grid"]') || document.querySelector('[role="grid"]');
    // Inline (default) or the shared floating window, per settings.ui.floating.
    if (window.CD && window.CD.placePanel) window.CD.placePanel(panel, gridRoot);
    else if (gridRoot && gridRoot.parentElement) gridRoot.parentElement.insertBefore(panel, gridRoot);
    else document.body.insertBefore(panel, document.body.firstChild);
    bindPanel(panel);
  }

  function bindPanel(panel) {
    state.els.panel = panel;
    state.els.status = panel.querySelector('[data-cd="status"]');
    state.els.count = panel.querySelector('[data-cd="count"]');
    state.els.total = panel.querySelector('[data-cd="total"]');
    state.els.download = panel.querySelector('[data-action="download"]');
    if (panel.dataset.cdBound) return;
    panel.dataset.cdBound = '1';
    panel.addEventListener('click', (e) => {
      const fb = e.target.closest('[data-fmt]');
      if (fb) { setFormat(fb.dataset.fmt); return; }
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const a = btn.dataset.action;
      if (a === 'close') { panel.remove(); if (state.obs) state.obs.disconnect(); }
      else if (a === 'all') selectAll();
      else if (a === 'clear') clearSel();
      else if (a === 'download') startDownload();
      else if (a === 'settings') { try { chrome.runtime.sendMessage({ type: 'cd/openOptions' }); } catch (e) {} }
    });
    panel.addEventListener('change', (e) => {
      const c = e.target.closest('[data-wordidx]');
      if (c) { setWordIndex(c.checked); return; }
      const t = e.target.closest('[data-namebytitle]');
      if (t) { setNameByTitle(t.checked); return; }
      const d = e.target.closest('[data-defense]');
      if (d) setDefenseMode(d.checked);
    });
    state.els.dests = panel.querySelector('[data-cd="dests"]');
    state.els.fmt = panel.querySelector('[data-cd="fmt"]');
    renderFormatToggle();
  }

  // PDF/Word format switch — shown only on screens that offer the native Word
  // download (decisions / judgments / protocols).
  function renderFormatToggle() {
    const el = state.els.fmt; if (!el) return;
    const isProtocol = !!(adapter.isProtocolScreen && adapter.isProtocolScreen(document));
    const supportsWord = adapter.supportsWordDownload(document);
    const defense = isProtocol && state.defenseMode; // protocols only; PDF-only
    const isDoc = !defense && supportsWord && state.docFormat === 'doc';
    const perDoc = !isDoc || state.wordSlowIndex; // PDF, or "Word with index" → file per doc
    const parts = [];
    if (supportsWord && !defense) {
      // Compact segmented PDF/Word switch (no "פורמט:" prefix — the buttons are
      // self-evident, and dropping it buys width so every control fits one row).
      parts.push('<span class="cd-fmt__seg"><button type="button" class="cd-fmt__b' + (!isDoc ? ' is-active' : '') + '" data-fmt="pdf">PDF</button>' +
        '<button type="button" class="cd-fmt__b' + (isDoc ? ' is-active' : '') + '" data-fmt="doc">Word</button></span>');
      if (isDoc) parts.push('<label class="cd-fmt__idx"><input type="checkbox" data-wordidx' + (state.wordSlowIndex ? ' checked' : '') + '> אינדקס</label>');
    }
    // Per-document naming: name by the document's own name in Net HaMishpat.
    if (perDoc) parts.push('<label class="cd-fmt__idx"><input type="checkbox" data-namebytitle' + (state.nameByTitle ? ' checked' : '') + '> שם מסמך</label>');
    // "סניגוריה" — protocols only: each protocol PDF keeps just first + last page.
    if (isProtocol) parts.push('<label class="cd-fmt__idx"><input type="checkbox" data-defense' + (state.defenseMode ? ' checked' : '') + '> סניגוריה</label>');
    el.innerHTML = parts.length ? '<span class="cd-fmt">' + parts.join('') + '</span>' : '';
  }
  function setFormat(f) {
    state.docFormat = (f === 'doc') ? 'doc' : 'pdf';
    if (w.CD && w.CD.saveSettings) { try { w.CD.saveSettings({ documentFormat: state.docFormat }); } catch (e) {} }
    renderFormatToggle();
    setStatus(state.docFormat === 'doc'
      ? 'מצב Word: הקבצים יורדו כקובצי Word מקוריים מנט המשפט (עד 5 בכל אצווה).'
      : 'מצב PDF: כל מסמך נבחר ייבנה כ-PDF.', 'idle');
  }
  function setWordIndex(v) {
    state.wordSlowIndex = !!v;
    if (w.CD && w.CD.saveSettings) { try { w.CD.saveSettings({ wordSlowIndex: state.wordSlowIndex }); } catch (e) {} }
    renderFormatToggle();
    setStatus(v
      ? 'מצב Word: עם אינדקס ושמות אינפורמטיביים (איטי — מוריד מסמך בכל פעם).'
      : 'מצב Word: מהיר (אצוות של 5, שמות נט המשפט).', 'idle');
  }
  function setNameByTitle(v) {
    state.nameByTitle = !!v;
    if (w.CD && w.CD.saveSettings) { try { w.CD.saveSettings({ nameByTitle: state.nameByTitle }); } catch (e) {} }
    setStatus(v
      ? 'שם הקובץ יהיה לפי שם המסמך בנט המשפט (למשל "כתב תביעה").'
      : 'שם הקובץ יהיה לפי סוג + תאריך + מספר תיק.', 'idle');
  }
  function setDefenseMode(v) {
    state.defenseMode = !!v;
    const patch = { defenseMode: state.defenseMode };
    if (v) { state.docFormat = 'pdf'; patch.documentFormat = 'pdf'; } // defense → PDF only
    if (w.CD && w.CD.saveSettings) { try { w.CD.saveSettings(patch); } catch (e) {} }
    renderFormatToggle();
    setStatus(v
      ? 'מצב סניגוריה: מכל פרוטוקול יורד רק העמוד הראשון והאחרון, כ-PDF.'
      : 'מצב סניגוריה כובה — חוזר להורדה מלאה.', 'idle');
  }

  function activeDestinations() {
    const d = (state.settings && state.settings.destinations) || { localZip: true };
    // If nothing is enabled, default to local ZIP so the button always works.
    if (!d.localZip && !d.server && !d.drive) return { localZip: true };
    return d;
  }

  function renderDestChips() {
    if (!state.els.dests) return;
    const d = activeDestinations();
    const chips = [];
    if (d.localZip) chips.push('ZIP');
    // The server (API) destination is hidden from the UI for now.
    if (d.drive) chips.push('Drive');
    state.els.dests.innerHTML = chips.map((c) => '<span class="cd-panel__dest">' + c + '</span>').join('');
  }

  function setStatus(text, kind) {
    const el = state.els.status; if (!el) return;
    el.textContent = text;
    el.classList.remove('idle', 'error'); if (kind) el.classList.add(kind);
  }
  function refreshCount() {
    if (state.els.count) state.els.count.textContent = String(state.selected.size);
    if (state.els.total) state.els.total.textContent = state.items.length + ' מסמכים';
    // Keep the button enabled while busy so it can act as a Cancel control.
    if (state.els.download) state.els.download.disabled = !state.busy && state.selected.size === 0;
  }

  function syncRows() {
    const rows = adapter.visibleRows(document);
    for (const r of rows) {
      if (!r.item) continue;
      const cell = r.cell || (r.el && r.el.querySelector('[role="gridcell"]'));
      if (!cell) continue;
      // On protocols we inject one checkbox per doc (protocol + transcript),
      // each in its own cell; hide the site's native checkbox there to avoid
      // showing two side by side.
      if (r.hideNative) {
        const nat = cell.querySelector('input[type="checkbox"]:not(.cd-row-cb)');
        if (nat) nat.style.display = 'none';
      }
      let cb = cell.querySelector('.cd-row-cb');
      if (!cb) {
        cb = document.createElement('input');
        // Non-protocol screens (decisions / motions / paper file): an ABSOLUTE
        // overlay box on the cell's RTL start (right) edge — like the hearings
        // grid — so the selector is consistently on the right. It MUST be out of
        // flow: an inline box inside the name cell's flex layout squeezed the name
        // to zero width and it vanished. Protocols keep the plain inline box in
        // their roomy icon cell (native checkbox hidden).
        cb.type = 'checkbox';
        cb.className = r.hideNative ? 'cd-row-cb' : 'cd-row-cb cd-row-cb--overlay cd-row-cb--right';
        if (!r.hideNative) {
          // Anchor the absolute box to the cell WITHOUT overriding its own
          // position (AG-Grid cells are already position:absolute; forcing
          // relative collapsed columns) — only add it on a genuinely static cell.
          if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
          // Open a gutter on the right (RTL start) so the right-aligned text
          // clears the box. border-box keeps the gutter inside the column width
          // (no widening → no column-collapse); the column is wide enough that
          // shifting the text left doesn't truncate it.
          cell.style.boxSizing = 'border-box';
          cell.style.paddingInlineStart = '18px';
        }
        cb.title = 'לבחירה להורדה (Shift = טווח)';
        cb.addEventListener('click', (ev) => {
          ev.stopPropagation();
          // Resolve the doc id FRESH from the checkbox's dataset (re-bound on
          // every syncRows pass) so a sorted grid or a transient empty-cell
          // render can't leave this box pointing at the wrong document.
          const docId = cb.dataset.cdDocId;
          if (!docId) return;
          const ri = parseInt(cb.dataset.cdRowIndex, 10);
          // Shift-click: (de)select the contiguous range in DISPLAY order
          // (by row-index), so the visual range matches what the user sees even
          // when the grid is sorted differently from the underlying store.
          if (ev.shiftKey && state.lastClickRowIndex != null && !isNaN(ri)) {
            const lo = Math.min(state.lastClickRowIndex, ri), hi = Math.max(state.lastClickRowIndex, ri);
            const want = cb.checked;
            document.querySelectorAll('.cd-row-cb').forEach((other) => {
              const ori = parseInt(other.dataset.cdRowIndex, 10);
              const oid = other.dataset.cdDocId;
              if (!oid || isNaN(ori) || ori < lo || ori > hi) return;
              if (want) state.selected.add(oid); else state.selected.delete(oid);
            });
            syncRows();
          } else {
            if (cb.checked) state.selected.add(docId); else state.selected.delete(docId);
          }
          if (!isNaN(ri)) state.lastClickRowIndex = ri;
          refreshCount();
        });
        cell.insertBefore(cb, cell.firstChild);
      }
      // (Re)bind this checkbox to the row's CURRENT item & display position on
      // every pass — the row→item mapping changes as the grid finishes rendering
      // or is re-sorted, and the click handler reads these dataset values live.
      cb.dataset.cdDocId = String(r.item.docId);
      if (r.rowIndex != null && !isNaN(r.rowIndex)) cb.dataset.cdRowIndex = String(r.rowIndex);
      const should = state.selected.has(r.item.docId);
      if (cb.checked !== should) cb.checked = should;
    }
    refreshCount();
  }

  // Administrative confirmations ("אישור על הגשת מסמך", "אישור פתיחה לתיק/לבקשה")
  // are auto-generated receipts, not substantive documents. We skip them in
  // "סמן הכל" by default; the user can still tick their row to include them.
  const CONFIRMATION_RE = /^\s*אישור/;
  function isConfirmation(it) {
    return CONFIRMATION_RE.test((it && it.docKind) || '');
  }

  function selectAll() {
    state.items = adapter.listAllItems(document);
    let skipped = 0;
    for (const it of state.items) {
      if (isConfirmation(it)) { skipped++; continue; }
      state.selected.add(it.docId);
    }
    syncRows();
    setStatus('נבחרו ' + state.selected.size + ' מסמכים' +
      (skipped ? ' · דולגו ' + skipped + ' אישורים (סמן ידנית אם דרוש)' : ''));
  }
  function clearSel() { state.selected.clear(); syncRows(); setStatus('הבחירה נמחקה', 'idle'); }

  // Limits for splitting large jobs into multiple ZIP parts (memory-safe).
  const MAX_PART_BYTES = 150 * 1024 * 1024; // ~150MB per ZIP part
  const MAX_PART_DOCS = 80;                  // or 80 documents, whichever first

  function progressKey(caseId) {
    return 'cd_progress_' + caseId + '_' + (adapter.readCaseId(document) ? location.pathname : '') + '_' +
      (state.items[0] ? state.items[0].docType : '');
  }
  function loadDone(key) {
    return new Promise((res) => { try { chrome.storage.local.get(key, (d) => res(new Set((d && d[key] && d[key].done) || []))); } catch (e) { res(new Set()); } });
  }
  function saveDone(key, set) {
    try { chrome.storage.local.set({ [key]: { done: Array.from(set), ts: Date.now() } }); } catch (e) {}
  }
  function clearDone(key) { try { chrome.storage.local.remove(key); } catch (e) {} }

  // Forget ONLY the documents this run was about, keeping the rest of the
  // case's resume record intact.
  //
  // The record is keyed per CASE, but a run covers whatever the user ticked. A
  // successful run used to wipe the whole key — so downloading 3 decisions out
  // of 485 discarded the "already fetched" mark for the other 482, and the next
  // full run started from zero instead of picking up the handful still missing.
  // Observed live: it cost a complete 33-minute re-download.
  //
  // Removing just this run's ids preserves both behaviours — re-clicking a
  // finished selection downloads it again, and everything outside the selection
  // still resumes. When nothing is left, drop the key so storage stays clean.
  function forgetDone(key, doneSet, ids) {
    try {
      for (const id of ids) doneSet.delete(String(id));
      if (doneSet.size) saveDone(key, doneSet);
      else clearDone(key);
    } catch (e) {}
  }

  // ── download → stream per-doc to destinations; split ZIP into parts ──────
  async function startDownload() {
    // If already running, treat the button as Cancel.
    if (state.busy) { state.cancel = true; setStatus('מבטל… ממתין לסיום המסמך הנוכחי.'); return; }
    if (state.selected.size === 0) return;

    // Word/DOC mode (decisions / judgments / protocols): the site delivers the
    // .doc via its OWN bulk download (the response triggers a download that a
    // background fetch can't capture). So drive the site's native flow
    // SYNCHRONOUSLY inside this user gesture — tick its checkboxes + fire its
    // own postback. Works on every Word-supported screen.
    // Defense mode (protocols only) forces the per-page PDF path — never Word —
    // so a stale stored documentFormat='doc' can't bypass the first+last slice.
    const defenseActive = state.defenseMode && !!(adapter.isProtocolScreen && adapter.isProtocolScreen(document));
    if (!defenseActive && state.docFormat === 'doc' && adapter.supportsWordDownload(document)) {
      state.items = adapter.listAllItems(document);
      triggerNativeWord(state.items.filter((it) => state.selected.has(it.docId)));
      return;
    }

    if (!JSZip || !JsPDF) { setStatus('שגיאה: ספריות הקובץ לא נטענו (טען מחדש את התוסף).', 'error'); return; }
    // Always reload settings so the latest popup choices apply (the panel may
    // have been open before the user changed destinations).
    if (w.CD && w.CD.getSettings) { state.settings = await w.CD.getSettings(); renderDestChips(); }
    const dests = activeDestinations();
    state.busy = true; state.cancel = false; setDownloadLabel('בטל'); refreshCount();
    startKeepAlive(); // keep the F5/SAML session warm across cleanup cooldowns
    // EVERYTHING below runs inside try/finally. Without it, any unexpected throw
    // left state.busy stuck at true: the button stayed "בטל" forever, pressing
    // it only set a cancel flag nothing was reading any more, and no new
    // download could be started until the page was reloaded. That is what
    // "it never came back" looked like after a run wedged mid-document.
    try {
    state.items = adapter.listAllItems(document);
    let chosen = state.items.filter((it) => state.selected.has(it.docId));
    if (!chosen.length) { setStatus('לא נמצאו פריטים.', 'error'); return; }

    const caseId = adapter.readCaseId(document) || 'תיק';
    const today = new Date().toISOString().slice(0, 10);
    state.recipe = null;

    // Resume support: skip docs already completed in a previous (interrupted) run.
    const pkey = progressKey(caseId);
    const done = await loadDone(pkey);
    const totalChosen = chosen.length;
    // What this run is responsible for — captured BEFORE the record narrows it,
    // so finishing can forget exactly these and nothing else.
    const runIds = chosen.map((it) => String(it.docId));
    const already = chosen.filter((it) => done.has(it.docId)).length;
    chosen = chosen.filter((it) => !done.has(it.docId));
    if (!chosen.length) {
      forgetDone(pkey, done, runIds);
      setStatus('כל ' + totalChosen + ' המסמכים שנבחרו כבר הורדו בריצה קודמת. לחיצה נוספת על "הורדה" תוריד אותם שוב.');
      return;
    }
    if (already) setStatus('ממשיך מריצה קודמת — דילוג על ' + already + ' שכבר הורדו.');

    // List label (the folder/category the docs came from) for naming.
    const listLabel = (chosen[0] && chosen[0].docType) || 'מסמכים';
    const nameStem = caseId + ' - ' + listLabel; // e.g. "80819-05-26 - החלטות"

    // Server/Drive config
    const serverEp = dests.server && state.settings && state.settings.server && state.settings.server.endpoint;
    const driveParent = dests.drive ? ((state.settings && state.settings.drive && state.settings.drive.folderId) || '') : '';

    // Drive: create/find a sub-folder "<caseId> - <listName>" under the
    // configured parent, and upload everything into it.
    // Upload straight into the folder the user picked — NO auto-created
    // sub-folder (that confused users: files landed in a folder they never
    // chose). Empty folderId → Drive root.
    let driveTargetId = driveParent, driveReady = !dests.drive, driveSetupErr = '';
    const driveSkipExisting = !!(state.settings && state.settings.dedupe && state.settings.dedupe.driveSkipExisting);
    let driveExistingIds = new Set();
    if (dests.drive) {
      driveReady = true;
      if (driveSkipExisting) {
        setStatus('בודק קבצים קיימים ב־Drive (מניעת כפילויות)…');
        const lr = await sendToSW({ type: 'cd/driveListDocIds', folderId: driveTargetId });
        if (lr && lr.ok && Array.isArray(lr.ids)) driveExistingIds = new Set(lr.ids.map(String));
      }
    }

    // Part accumulator for local ZIP
    let part = null, partBytes = 0, partCount = 0, partIndex = 1, partRows = [];
    function newPart() { part = new JSZip(); partBytes = 0; partCount = 0; partRows = []; }
    async function flushPart(isLast) {
      if (!part || partCount === 0) return;
      part.file('index.csv', toCsv(partRows));
      const label = sanitize('נט-המשפט_' + nameStem + '_' + today + (isLast && partIndex === 1 ? '' : '_חלק' + partIndex), 120) + '.zip';
      const blob = await part.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      saveBlob(blob, label);
      partIndex++; part = null;
    }
    if (dests.localZip) newPart();

    let ok = 0, sOk = 0, sFail = 0, dOk = 0, dFail = 0, dSkip = 0, sessionExpired = false;
    const allRows = []; // index of SUCCEEDED docs; still-failed docs appended at the end
    // Why the last document failed, so the run can report the truth instead of
    // blaming a rate limit for everything (see viewerMisses below).
    let lastErr = '';
    let viewerMisses = 0; // docs whose failure was "the viewer wasn't served"

    // The viewer refused to open the document: the btnDocument postback came
    // back 200 with the list re-rendered and no DocumentNumber, or GetAllImages
    // returned no pages. Verified live that this is NOT permanent — the public
    // portal serves this flow fine on a healthy session, but it degrades into
    // exactly these two symptoms under rapid automated postbacks (its
    // bot/rate protection), and then no amount of waiting inside one run
    // recovers it. So a whole pass of these ends the run with an honest
    // message instead of eight escalating "the court blocked us" cooldowns.
    function isViewerMiss(msg) {
      return msg === 'לא נמצא מזהה מסמך' || msg === 'השרת לא החזיר עמודים';
    }
    function onPublicPortal() {
      return !!(CD.isPublicPortal && CD.isPublicPortal());
    }

    // Process ONE document: fetch → build PDF → deliver to all destinations.
    // Returns true on success. SESSION_EXPIRED sets the flag and aborts the run.
    async function processOne(it) {
      let images = null;
      for (let attempt = 0; ; attempt++) {
        try {
          const dn = await fetchDocumentNumber(it);
          if (!dn) throw new Error('לא נמצא מזהה מסמך');
          const imgs = await fetchAllImages(dn);
          if (!imgs.length) throw new Error('השרת לא החזיר עמודים');
          images = imgs; break;
        } catch (e) {
          const msg = (e && e.message) || String(e);
          if (msg === 'SESSION_EXPIRED') { sessionExpired = true; return false; }
          // Record the reason only when we actually give up on this document —
          // a transient error that the next attempt recovers from must not end
          // up quoted in the run summary.
          if (state.cancel || attempt >= PDF_MAX_RETRY) {
            lastErr = msg;
            if (isViewerMiss(msg)) viewerMisses++;
            return false;
          }
          await wsleep(1000 * (attempt + 1) + 500); // 1.5s, 2.5s, 3.5s, 4.5s
        }
      }
      // "סניגוריה" mode (protocols screen only): keep just the first + last page.
      const defense = state.defenseMode && !!(adapter.isProtocolScreen && adapter.isProtocolScreen(document));
      if (defense && images.length > 2) images = [images[0], images[images.length - 1]];
      const ord = already + ok + 1;
      let bytes;
      try { bytes = await buildPdfBytes(images, ord, totalChosen); } catch (e) { return false; }
      ok++;
      const filename = pdfName(ord, it, caseId, defense ? '(עמ׳ ראשון ואחרון)' : '');
      const row = csvRow(ord, filename, it, 'הורד', '');
      allRows.push(row);
      const meta = { caseId, docType: it.docType || '', date: it.date || '', submittedBy: it.submittedBy || '', title: it.title || '', docId: it.docId };
      if (dests.localZip) {
        part.file(filename, bytes); partBytes += bytes.byteLength; partCount++;
        partRows.push(row);
        if (partBytes >= MAX_PART_BYTES || partCount >= MAX_PART_DOCS) { setStatus('שומר חלק ' + partIndex + '…'); await flushPart(false); newPart(); }
      }
      if (serverEp) { const r = await sendToSW({ type: 'cd/uploadServer', endpoint: serverEp, apiKey: (state.settings.server.apiKey || ''), filename, bytes, meta }); if (r && r.ok) sOk++; else sFail++; }
      if (dests.drive && driveReady) {
        if (driveSkipExisting && driveExistingIds.has(String(it.docId))) { dSkip++; }
        else { const r = await sendToSW({ type: 'cd/uploadDrive', folderId: driveTargetId, filename, bytes, docId: it.docId }); if (r && r.ok) { dOk++; driveExistingIds.add(String(it.docId)); } else dFail++; }
      }
      done.add(it.docId); if ((ok % 10) === 0) saveDone(pkey, done);
      return true;
    }

    // Main pass + automatic cleanup passes. The court server blocks bursts after
    // a cumulative number of per-document requests (a long cooldown follows), so
    // after each pass we wait out the cooldown and re-attempt only the docs that
    // are still missing — until none remain (or a full pass makes no progress).
    let pending = chosen.slice();
    let noProgress = 0;
    let viewerRefused = false;
    for (let pass = 1; pass <= CLEANUP_MAX_PASSES; pass++) {
      if (state.cancel || sessionExpired || !pending.length) break;
      if (pass > 1) {
        const cd = CLEANUP_COOLDOWN_S + (pass - 2) * 60; // escalate the wait: 120s, 180s, 240s…
        // The keep-alive probes the session while we wait; if it reports the
        // login page there is nothing left to wait for.
        await waitUntilElapsed(cd,
          (left) => setStatus('סבב ניקוי ' + (pass - 1) + ': ממתין ' + left + 'ש׳ לאיפוס חסימת נט המשפט (' + pending.length + ' נותרו · ' + ok + ' הוכנו)…'),
          () => state.cancel || state.sessionLost);
        if (state.cancel) break;
        if (state.sessionLost) { sessionExpired = true; break; }
      }
      const before = pending.length;
      const stillFailed = [];
      for (let i = 0; i < pending.length; i++) {
        if (state.cancel || sessionExpired) { for (let j = i; j < pending.length; j++) stillFailed.push(pending[j]); break; }
        if (state.sessionLost) { sessionExpired = true; for (let j = i; j < pending.length; j++) stillFailed.push(pending[j]); break; }
        const it = pending[i];
        setStatus((pass > 1 ? 'סבב ניקוי ' + (pass - 1) + ' — ' : '') + 'מעבד ' + (ok + 1) + '/' + totalChosen + ': ' + (it.title || '').slice(0, 40) + '…');
        const okItem = await processOne(it);
        if (!okItem) stillFailed.push(it);
        if (i + 1 < pending.length && !state.cancel) await wsleep(PDF_THROTTLE_MS);
      }
      pending = stillFailed;
      if (!pending.length || sessionExpired) break;
      // Nothing came through and EVERY failure was the viewer refusing to open
      // the document. Waiting it out inside the run doesn't recover it, so stop
      // instead of sitting through 8 escalating cooldowns — the old behaviour
      // spent ~20 minutes announcing a court-side block that was never
      // happening. The progress record is kept, so "הורדה" resumes later.
      if (pass === 1 && !ok && viewerMisses >= pending.length) { viewerRefused = true; break; }
      noProgress = (pending.length >= before) ? noProgress + 1 : 0;
      if (noProgress >= 2) break; // two cooldown+passes with zero progress → give up
    }
    let fail = pending.length;
    // Record still-failed docs in the index (so the manifest is complete), with
    // the reason we actually observed rather than a blanket "blocked".
    const failReason = viewerRefused
      ? 'נט המשפט סירבה לפתוח את המסמך לצפייה'
      : (lastErr || 'נכשל אחרי ניסיונות חוזרים');
    for (const it of pending) {
      const r = csvRow(0, '', it, 'נכשל', failReason);
      allRows.push(r); if (dests.localZip) partRows.push(r);
    }

    // Flush remaining ZIP part(s)
    if (dests.localZip) { try { await flushPart(true); } catch (e) {} }

    // Upload a full index.csv to Drive / server too (not only the local ZIP).
    if (allRows.length) {
      const csvBytes = new TextEncoder().encode(toCsv(allRows)).buffer;
      const idxName = sanitize('index_' + nameStem + '_' + today, 120) + '.csv';
      if (dests.drive && driveReady) {
        const r = await sendToSW({ type: 'cd/uploadDrive', folderId: driveTargetId, filename: idxName, bytes: csvBytes, mimeType: 'text/csv' });
        if (r && r.ok) dOk++; else dFail++;
      }
      if (serverEp) {
        await sendToSW({ type: 'cd/uploadServer', endpoint: serverEp, apiKey: (state.settings.server.apiKey || ''), filename: idxName, bytes: csvBytes, mimeType: 'text/csv', meta: { caseId, kind: 'index' } });
      }
    }
    saveDone(pkey, done);

    const summary = [];
    if (dests.localZip) summary.push('ZIP ✓ (' + (partIndex - 1) + ' חלקים)');
    if (serverEp) summary.push('שרת ' + (sFail ? '⚠ ' + sOk + '/' + (sOk + sFail) : '✓ ' + sOk));
    else if (dests.server) summary.push('שרת ✗ (לא הוגדרה כתובת — ⚙)');
    if (dests.drive) {
      if (!driveReady) summary.push('Drive ✗ (' + (driveSetupErr || 'לא מחובר — ⚙').slice(0, 30) + ')');
      else {
        const dfn = (state.settings && state.settings.drive && state.settings.drive.folderName) || 'מסמכי נט המשפט';
        summary.push('Drive→"' + dfn + '" ✓ ' + dOk + (dSkip ? ' · דילג על ' + dSkip + ' כפולים' : '') + (dFail ? ' · ' + dFail + ' נכשלו' : ''));
      }
    }

    if (sessionExpired) {
      setStatus('⚠ פג תוקף ההזדהות אחרי ' + ok + ' מסמכים — נט המשפט ניתקה את הסשן. ' +
        (fail ? fail + ' מסמכים נותרו. ' : '') +
        'כל מה שהוכן נשמר: התחבר/י מחדש בלשונית זו ולחצ/י "הורדה" שוב — ההורדה תמשיך ' +
        'מהמסמך שבו נעצרה ולא תתחיל מהתחלה. ' + summary.join(' · '), 'error');
    } else if (state.cancel) {
      setStatus('בוטל. ' + ok + ' מסמכים הוכנו ונשמרו. ' + summary.join(' · '));
    } else if (viewerRefused) {
      // Not a court-side rate limit, and not a permanent limitation either —
      // the portal simply stopped opening documents for this session. Keep the
      // progress record so a later click resumes instead of restarting.
      setStatus('נט המשפט סירבה לפתוח את המסמכים לצפייה, ולכן לא נבנה אף PDF' +
        (onPublicPortal()
          ? '. בפורטל הציבורי (ללא הזדהות) זה קורה כשההגנה מפני גישה אוטומטית נכנסת לפעולה — כדאי להמתין מספר דקות וללחוץ "הורדה" שוב, או להתחבר בהזדהות ממשלתית'
          : '. כדאי לרענן את העמוד וללחוץ "הורדה" שוב') +
        '. מה שכבר ירד נשמר.', 'error');
    } else if (fail) {
      // Keep the progress record so a re-click of "הורדה" resumes only the
      // still-missing docs (do NOT clearDone).
      setStatus('⚠ הסתיים — ' + ok + ' מסמכים. ' + summary.join(' · ') + ' · ' + fail + ' נכשלו' +
        (lastErr ? ' (' + lastErr + ')' : '') + '. לחצ/י "הורדה" שוב כדי להמשיך מהם.', 'error');
    } else {
      forgetDone(pkey, done, runIds);
      setStatus('✓ הסתיים — ' + ok + ' מסמכים. ' + summary.join(' · '), '');
    }
    } catch (e) {
      // Surface it instead of dying silently — and keep the progress record so
      // pressing "הורדה" again resumes rather than restarting.
      setStatus('⚠ ההורדה נעצרה בשגיאה: ' + ((e && e.message) || e) +
        '. מה שכבר ירד נשמר — לחצ/י "הורדה" שוב כדי להמשיך מהנקודה.', 'error');
    } finally {
      finishRun();   // ALWAYS: releases the panel and stops the keep-alive
    }
  }

  function wsleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  // Wait `seconds` of WALL-CLOCK time, reporting the real remaining time.
  //
  // The cooldowns used to count 120 separate one-second sleeps. In a background
  // tab Chrome applies intensive timer throttling — roughly one wake per minute
  // once the page has been hidden a while with no network activity — so those
  // 120 ticks took about two HOURS instead of two minutes. Measured live on a
  // 485-document run: the counter moved 2 seconds in 97, then 0 in 20. That is
  // what "it went into cooldown and never came back" actually was: not a hang,
  // a countdown running ~50× too slow, long enough for the SSO session to die.
  //
  // Deriving the remaining time from a deadline makes throttling harmless: a
  // throttled sleep overshoots the end by at most one wake instead of
  // multiplying the whole wait.
  async function waitUntilElapsed(seconds, onTick, abort) {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
      if (abort && abort()) return;
      onTick(Math.max(1, Math.ceil((until - Date.now()) / 1000)));
      await wsleep(Math.min(1000, Math.max(50, until - Date.now())));
    }
  }

  // ── Session keep-alive ───────────────────────────────────────────────────
  // Net HaMishpat's F5/SAML session idles out after a period of NO requests.
  // During processing the download requests keep it warm, but the cleanup
  // cooldowns (2–4 min of waiting) are idle — so ping a light authenticated
  // resource every ~3 min while a download is active to reset the idle timer.
  // (Cannot extend an absolute session lifetime — that needs re-login.)
  let _keepAliveTimer = null;
  // 90s, not 3 minutes: the gaps this has to cover are the cleanup cooldowns,
  // and a heavy case strings enough of them together to cross the SSO idle
  // timeout. Reported from the field on a 66-document run.
  const KEEPALIVE_MS = 90000;

  // WHAT TO PING — this matters more than it looks.
  //
  // A static .css/.js is the safest thing to request, and that is what this used
  // to fetch. But static files are served without entering the ASP.NET session
  // pipeline, so pinging one very likely does NOT reset the session's idle
  // timer: the keep-alive looked alive while renewing nothing.
  //
  // The viewer's WebMethod is the better target. It is a POST to a real .aspx,
  // so it traverses the full authenticated pipeline (F5/SSO and the app), and
  // with a dummy document number it is inert — verified live against both
  // portals, where it answers 200 {"d":[]} and changes nothing. Tiny response,
  // no page state touched, indistinguishable from ordinary app traffic.
  function keepAliveRequest() {
    const root = (CD.appRoot && CD.appRoot()) || '';
    if (!root) return null;
    return {
      url: root + '/Viewer/NGCSViewerPage.aspx/GetAllImages',
      init: {
        method: 'POST', credentials: 'include', cache: 'no-store',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Requested-With': 'XMLHttpRequest' },
        // A well-formed but non-existent document number. A MALFORMED body gets
        // the WAF block page instead — verified — so keep the shape valid.
        body: JSON.stringify({ documentNumber: '00000000000000000000000000000000', startPage: 1 }),
      },
    };
  }
  // The ping doubles as a session PROBE. Previously a session that died during a
  // cooldown was only discovered by the next document request, minutes later —
  // and if the run was wedged, never. Now the loops see it immediately.
  async function pingKeepAlive() {
    try {
      const req = keepAliveRequest();
      if (!req) return;
      const res = await fetchT(req.url, req.init, 15000);
      const body = await res.text();
      if (res.status === 401 ||
          /nidp\/saml2|login\.gov\.il|does not support JavaScript, press the Continue/i.test(body)) {
        state.sessionLost = true;
      }
    } catch (e) {
      // A failed ping proves nothing on its own — the network blips, the WAF
      // throttles. Never abort a run over it; only a positive login-page match
      // counts as "the session is gone".
    }
  }
  function startKeepAlive() {
    stopKeepAlive();
    state.sessionLost = false;
    pingKeepAlive();
    _keepAliveTimer = setInterval(pingKeepAlive, KEEPALIVE_MS);
  }
  function stopKeepAlive() { if (_keepAliveTimer) { clearInterval(_keepAliveTimer); _keepAliveTimer = null; } }

  // ASP.NET hands a NEW __VIEWSTATE/__EVENTVALIDATION in every postback response;
  // the next postback must use them or the server rejects it. We thread them
  // across the Word batches (each postback after the first reuses stale state
  // otherwise — which silently breaks every batch but the first).
  function htmlDecode(s) {
    return String(s == null ? '' : s)
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }
  function parseViewState(html) {
    const out = {};
    ['__VIEWSTATE', '__VIEWSTATEGENERATOR', '__EVENTVALIDATION', '__VIEWSTATEENCRYPTED'].forEach((k) => {
      const m = html.match(new RegExp('(?:id|name)="' + k + '"[^>]*\\bvalue="([^"]*)"')) ||
        html.match(new RegExp('\\bvalue="([^"]*)"[^>]*(?:id|name)="' + k + '"'));
      if (m) out[k] = htmlDecode(m[1]);
    });
    return out;
  }

  // Word download — pure fetch, no DOM interaction. Confirmed live: the bulk
  // "הורדת מסמכי Word" postback returns HTML whose window.open points at
  // /Ngcs.Web.Secured/DownloadDocuments.aspx?<token> (the actual Word/ZIP file).
  // So per batch of ≤5 we POST the postback (selection built straight into the
  // body by adapter.getNativeBulkRequest — no checkbox ticking, no
  // virtualization), extract the DownloadDocuments URL, fetch the file, and save
  // it. No reload, no popup, no user gesture. Works for any count via batching.

  // Pick a collision-free name inside the combined ZIP (keeps the site's names).
  function uniqueInZip(used, name) {
    let out = sanitize(name, 120) || 'doc';
    const dot = out.lastIndexOf('.');
    const base = dot > 0 ? out.slice(0, dot) : out;
    const ext = dot > 0 ? out.slice(dot) : '';
    let n = 2, cur = out;
    while (used[cur]) { cur = base + ' (' + n + ')' + ext; n++; }
    used[cur] = true;
    return cur;
  }
  // Extract the Word files from a batch's downloaded blob: if it's a ZIP, open
  // it and return each contained file; otherwise return the blob as one file.
  async function extractWordFiles(blob, ct, fallbackName) {
    const buf = await blob.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const looksZip = (u8[0] === 0x50 && u8[1] === 0x4B) || (ct || '').indexOf('zip') !== -1;
    if (looksZip && JSZip) {
      try {
        const z = await JSZip.loadAsync(buf);
        const names = Object.keys(z.files).filter((n) => !z.files[n].dir);
        if (names.length) {
          const out = [];
          for (const n of names) out.push({ name: n.split('/').pop(), u8: await z.files[n].async('uint8array') });
          return out;
        }
      } catch (e) { /* not a readable zip → fall through */ }
    }
    return [{ name: fallbackName, u8: u8 }];
  }

  // POST the bulk-Word postback for `items`, follow the DownloadDocuments
  // handler, and return its extracted Word files. vsRef.vs threads __VIEWSTATE
  // between calls (required, or only the first call works).
  async function fetchWordBatch(items, vsRef) {
    const req = adapter.getNativeBulkRequest(items, document);
    const body = new URLSearchParams(req.body);
    if (vsRef.vs) Object.keys(vsRef.vs).forEach((k) => body.set(k, vsRef.vs[k]));
    const res = await fetchT(req.url, { method: 'POST', credentials: 'include', headers: req.headers, body: body.toString() });
    if (res.status === 401) return { sessionExpired: true };
    const html = await res.text();
    // The court SSO returns a SAML logout / login.gov.il interstitial (HTTP 200,
    // not 401) once the session expires — detect it so the user gets a clear
    // "re-login" message instead of a misleading "failed".
    if (/nidp\/saml2|login\.gov\.il|does not support JavaScript, press the Continue/i.test(html)) return { sessionExpired: true };
    const nv = parseViewState(html); if (Object.keys(nv).length) vsRef.vs = Object.assign(vsRef.vs || {}, nv);
    // Success FIRST: if the site produced a DownloadDocuments URL, fetch the file.
    const m = html.match(/window\.open\(\s*['"]([^'"]*DownloadDocuments[^'"]+)['"]/i);
    if (m) {
      const dl = await fetchT(new URL(m[1].replace(/&amp;/g, '&'), location.href).href, { credentials: 'include' });
      if (!dl.ok) return { fail: true };
      const blob = await dl.blob();
      if (!blob || blob.size < 64) return { fail: true };
      const ct = (dl.headers.get('content-type') || '').toLowerCase();
      const fb = filenameFromCD(dl.headers.get('content-disposition'), 'word' + guessExt(ct));
      return { files: await extractWordFiles(blob, ct, fb) };
    }
    // No download URL. Net HaMishpat offers only a MINORITY of decisions as
    // Word — verified live against a 19-decision case: exactly 2 were
    // exportable, and NOTHING in the ArrayStore predicts which (IsIDCPublished,
    // IsIDCPublishedForSummary, SummaryVersionDocumentID and IsCanceledDecision
    // were identical across all 19, and the decision name doesn't correlate
    // either). So "no download URL" is the NORMAL answer for most documents,
    // not an error — the run must say "not available as Word", never
    // "Net HaMishpat blocked us".
    //
    // Do NOT test for `btnDownloadWordDocs2` here: it is a hidden <a> that the
    // decisions screen renders into EVERY response, including successful ones
    // (verified on an untouched page and on a 200 that did carry a
    // DownloadDocuments URL). Keying "blocked" off it painted every failure —
    // session, network, server error — as a court-side block, with no retry and
    // no way for the user to tell the difference.
    //
    // The פרוטוקולים screen does put the warning in the HTML, so when that text
    // is present we know it's unavailable rather than merely inferring it.
    if (html.indexOf('אינם ניתנים להורדה') !== -1) return { unavailable: true, confirmed: true };
    // Otherwise: the postback came back as a normal page render with no file and
    // no warning — on החלטות/פסקי דין that is what an unexportable document
    // looks like, because the warning modal's text is injected client-side.
    if (/btnDownloadWordDocs/.test(html)) return { unavailable: true, confirmed: false };
    // No Word UI in the response at all → this isn't the list screen answering;
    // treat it as a genuine failure so it gets retried and reported as one.
    return { fail: true };
  }
  function bufOf(u8) { return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength); }

  let wordRunning = false;
  async function triggerNativeWord(chosen) {
    if (wordRunning) return;
    if (!chosen || !chosen.length) { setStatus('לא נבחרו מסמכים.', 'error'); return; }
    wordRunning = true;
    state.wordCancel = false;
    startKeepAlive(); // keep the session warm across cleanup cooldowns
    if (w.CD && w.CD.getSettings) { try { state.settings = await w.CD.getSettings(); } catch (e) {} }
    const slow = !!(state.settings && state.settings.wordSlowIndex); // one-at-a-time → informative names + index
    const dests = activeDestinations();
    const caseId = adapter.readCaseId(document) || 'תיק';
    const listLabel = (chosen[0] && chosen[0].docType) || 'מסמכים';
    const nameStem = caseId + ' - ' + listLabel; // folder/zip stem — NO date (stable across downloads)
    const total = chosen.length;

    const serverEp = dests.server && state.settings && state.settings.server && state.settings.server.endpoint;
    // Upload straight into the chosen folder — no auto sub-folder. Empty → root.
    let driveTargetId = (state.settings && state.settings.drive && state.settings.drive.folderId) || '';
    let driveReady = false, driveExisting = new Set();
    if (dests.drive) {
      driveReady = true;
      // Skip docs already in the Drive folder (slow mode only — that's where a
      // per-file docId exists). Lets re-downloads add without duplicating.
      if (slow && state.settings.dedupe && state.settings.dedupe.driveSkipExisting) {
        showWordMask('בודק קבצים קיימים ב־Drive…', 0);
        const lr = await sendToSW({ type: 'cd/driveListDocIds', folderId: driveTargetId });
        if (lr && lr.ok && Array.isArray(lr.ids)) driveExisting = new Set(lr.ids.map(String));
      }
    }
    const saveToDisk = dests.localZip || (!serverEp && !driveReady);
    const master = (saveToDisk && JSZip) ? new JSZip() : null; // combined ZIP for disk
    const usedZip = {};
    const indexRows = [];

    // Deliver one Word file to every enabled destination (disk→ZIP, Drive/server
    // → individual files).
    async function deliver(u8, name, item, skipDrive) {
      const nm = sanitize(name, 120) || 'doc';
      if (master) master.file(uniqueInZip(usedZip, nm), u8);
      else if (saveToDisk) saveBlob(new Blob([u8]), nm);
      // skipDrive: this doc is already in the Drive folder (dedup) — still deliver
      // it to disk/server, just don't re-upload it to Drive.
      if (driveReady && !skipDrive) await sendToSW({ type: 'cd/uploadDrive', folderId: driveTargetId, filename: nm, bytes: bufOf(u8), mimeType: 'application/octet-stream', docId: item ? item.docId : undefined });
      if (serverEp) await sendToSW({ type: 'cd/uploadServer', endpoint: serverEp, apiKey: (state.settings.server.apiKey || ''), filename: nm, bytes: bufOf(u8), mimeType: 'application/octet-stream', meta: { caseId, kind: 'word', docType: listLabel } });
      if (item) indexRows.push(csvRow(indexRows.length + 1, nm, item, 'הורד', ''));
    }

    let ok = 0, unavailable = 0, fail = 0, skipped = 0, sessionExpired = false;
    const vsRef = { vs: null };
    showWordMask('מוריד Word — 0/' + total + '…', 0);
    try {
      if (slow) {
        // Process ONE doc (one-at-a-time → informative name + index entry).
        // Returns true when handled (downloaded / already-in-Drive / not
        // available as Word); false when the server refused it (retry later).
        async function processOneWord(item) {
          const inDrive = driveReady && driveExisting.has(String(item.docId));
          if (inDrive && !saveToDisk && !serverEp) { skipped++; return true; }
          let r = null;
          for (let attempt = 0; ; attempt++) {
            r = await fetchWordBatch([item], vsRef);
            if (r.sessionExpired || r.unavailable || r.files) break;
            if (state.wordCancel || attempt >= PDF_MAX_RETRY) break;
            await wsleep(1000 * (attempt + 1) + 500);
          }
          if (r.sessionExpired) { sessionExpired = true; return false; }
          // Not offered as Word by Net HaMishpat — a normal answer for most
          // decisions, so don't retry and don't call it a failure.
          if (r.unavailable) { unavailable++; return true; }
          if (!r.files) return false;                // genuine failure — retry later
          let k = 0;
          for (const f of r.files) {
            const ext = (f.name.match(/\.[a-z0-9]+$/i) || ['.doc'])[0];
            const nm = infoStem(item, caseId) + (r.files.length > 1 ? ' (' + (++k) + ')' : '') + ext;
            await deliver(f.u8, nm, item, inDrive);
          }
          ok++;
          return true;
        }
        // Main pass + automatic cleanup passes (long cooldown between them so the
        // server's burst block resets), until every doc is downloaded.
        let pending = chosen.slice();
        let noProgress = 0;
        for (let pass = 1; pass <= CLEANUP_MAX_PASSES; pass++) {
          if (state.wordCancel || sessionExpired || !pending.length) break;
          if (pass > 1) {
            const cd = CLEANUP_COOLDOWN_S + (pass - 2) * 60; // escalate: 120s, 180s, 240s…
            await waitUntilElapsed(cd,
              (left) => showWordMask('סבב ניקוי ' + (pass - 1) + ': ממתין ' + left + 'ש׳ לאיפוס חסימת נט המשפט (' + pending.length + ' נותרו · ' + ok + ' הוכנו)…', ok / total),
              () => state.wordCancel || state.sessionLost);
            if (state.wordCancel) break;
            if (state.sessionLost) { sessionExpired = true; break; }
          }
          const before = pending.length;
          const stillFailed = [];
          for (let i = 0; i < pending.length; i++) {
            if (state.wordCancel || sessionExpired) { for (let j = i; j < pending.length; j++) stillFailed.push(pending[j]); break; }
            const item = pending[i];
            showWordMask((pass > 1 ? 'סבב ניקוי ' + (pass - 1) + ' — ' : '') + 'מוריד Word (עם אינדקס) — ' + (ok + 1) + '/' + total + '…', ok / total);
            const okItem = await processOneWord(item);
            if (!okItem) stillFailed.push(item);
            if (i + 1 < pending.length && !state.wordCancel) await wsleep(PDF_THROTTLE_MS);
          }
          pending = stillFailed;
          if (!pending.length || sessionExpired) break;
          noProgress = (pending.length >= before) ? noProgress + 1 : 0;
          if (noProgress >= 2) break;
        }
        fail = pending.length;
      } else {
        const totalBatches = Math.ceil(total / WORD_BATCH);
        let batchNum = 0;
        for (let i = 0; i < chosen.length; i += WORD_BATCH) {
          if (state.wordCancel) break;
          batchNum++;
          const batch = chosen.slice(i, i + WORD_BATCH);
          showWordMask('מוריד Word — אצווה ' + batchNum + '/' + totalBatches + ' (' + ok + '/' + total + ')…', ok / total);
          const r = await fetchWordBatch(batch, vsRef);
          if (r.sessionExpired) { sessionExpired = true; break; }
          if (r.files) {
            for (const f of r.files) await deliver(f.u8, f.name, null);
            ok += batch.length;
            await wsleep(300);
            continue;
          }
          // The batch produced no file AS A WHOLE — usually because at least one
          // document in it isn't offered as Word (נט המשפט returns "המסמכים
          // הבאים אינם ניתנים להורדה" and refuses the entire selection). Most
          // decisions are in that state, so a mixed batch is the common case:
          // retry each item alone so the available ones still download.
          if (batch.length === 1) { if (r.unavailable) unavailable++; else fail++; await wsleep(250); continue; }
          showWordMask('חלק מהמסמכים אינם זמינים כ-Word — מוריד את השאר בנפרד (' + ok + '/' + total + ')…', ok / total);
          for (const item of batch) {
            if (state.wordCancel) break;
            const rr = await fetchWordBatch([item], vsRef);
            if (rr.sessionExpired) { sessionExpired = true; break; }
            if (rr.files) { for (const f of rr.files) await deliver(f.u8, f.name, null); ok++; }
            else if (rr.unavailable) unavailable++;
            else fail++;
            await wsleep(250);
          }
          if (sessionExpired) break;
          await wsleep(300);
        }
      }

      // index.csv (slow mode) → into the combined ZIP and to Drive/server.
      if (slow && indexRows.length) {
        const csv = toCsv(indexRows);
        if (master) master.file('index.csv', csv);
        const csvBytes = new TextEncoder().encode(csv).buffer;
        const idxName = 'index_' + sanitize(nameStem, 100) + '.csv';
        if (driveReady) await sendToSW({ type: 'cd/uploadDrive', folderId: driveTargetId, filename: idxName, bytes: csvBytes, mimeType: 'text/csv' });
        if (serverEp) await sendToSW({ type: 'cd/uploadServer', endpoint: serverEp, apiKey: (state.settings.server.apiKey || ''), filename: idxName, bytes: csvBytes, mimeType: 'text/csv', meta: { caseId, kind: 'index' } });
      }
      // Save the combined ZIP to disk once.
      if (master && ok && !state.wordCancel) {
        showWordMask('אורז ל-ZIP אחד…', 1);
        const zipName = sanitize('נט-המשפט_' + nameStem + '_Word', 110) + '.zip';
        saveBlob(await master.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } }), zipName);
      }
    } finally {
      stopKeepAlive();
      wordRunning = false;
      hideWordMask();
    }

    const extra = (driveReady ? ' · Drive ✓' : '') + (serverEp ? ' · שרת ✓' : '') + (skipped ? ' · דילג על ' + skipped + ' קיימים' : '');
    if (sessionExpired) {
      setStatus('⚠ פג תוקף הסשן אחרי ' + ok + ' מסמכים. התחבר/י מחדש ונסה/י שוב.' + extra, 'error');
    } else if (state.wordCancel) {
      setStatus('בוטל. ירדו ' + ok + ' מסמכים כ-Word.' + extra);
    } else if (!ok && skipped && !fail && !unavailable) {
      // Everything was already in Drive — benign, not an error.
      setStatus('✓ כל ' + skipped + ' המסמכים כבר קיימים ב-Drive — לא הועלו מחדש. (כדי להוריד גם למחשב, ניתן לסמן יעד ZIP בהגדרות.)');
    } else if (!ok && !fail && unavailable) {
      // NOTHING was available as Word. This is the case that read as "the Word
      // download is broken": Net HaMishpat offers only a minority of decisions
      // as Word (2 of 19 in the case this was diagnosed on), so selecting a
      // whole folder legitimately yields zero files. Say that plainly, and
      // point at PDF — which works for all of them.
      setStatus('נט המשפט לא מציעה אף אחד מ-' + unavailable + ' המסמכים שנבחרו כקובץ Word — ' +
        'הורדת Word זמינה רק לחלק מההחלטות, וזו מגבלה של נט המשפט ולא תקלה בתוסף. ' +
        'כדי לקבל את המסמכים האלה יש לעבור למצב PDF.' + extra, 'error');
    } else {
      const parts = [];
      if (ok) parts.push(ok + ' מסמכים' + (master ? ' ב-ZIP אחד' : '') + (slow ? ' + אינדקס' : ''));
      if (unavailable) parts.push(unavailable + ' אינם זמינים כ-Word בנט המשפט');
      if (fail) parts.push(fail + ' נכשלו');
      setStatus((ok ? '✓ ' : '⚠ ') + 'הסתיים — ' + (parts.join(' · ') || '0 מסמכים') + ' (Word).' + extra +
        (ok ? ' בדוק/י את תיקיית ההורדות.' : '') +
        (unavailable ? ' מסמך שאינו זמין כ-Word ניתן להוריד במצב PDF.' : ''), ok ? '' : 'error');
    }
  }

  // ── full-screen Word mask (steady overlay across the per-batch reloads) ──
  function showWordMask(text, frac) {
    let m = document.getElementById('cd-word-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'cd-word-mask'; m.className = 'cd-collect-mask'; m.dir = 'rtl';
      m.innerHTML = '<div class="cd-collect-mask__card">' +
        '<div class="cd-collect-mask__spin"></div>' +
        '<div class="cd-collect-mask__title">מוריד מסמכי Word…</div>' +
        '<div class="cd-collect-mask__msg" data-cd-wm="msg"></div>' +
        '<div class="cd-collect-mask__bar"><div class="cd-collect-mask__fill" data-cd-wm="fill"></div></div>' +
        '<button type="button" class="cd-collect-mask__cancel" data-cd-wm="cancel">בטל</button>' +
        '</div>';
      (document.body || document.documentElement).appendChild(m);
      const c = m.querySelector('[data-cd-wm="cancel"]');
      if (c) c.addEventListener('click', function () { state.wordCancel = true; });
    }
    if (text != null) { const e = m.querySelector('[data-cd-wm="msg"]'); if (e) e.textContent = text; }
    if (typeof frac === 'number') { const f = m.querySelector('[data-cd-wm="fill"]'); if (f) f.style.width = Math.max(0, Math.min(100, Math.round(frac * 100))) + '%'; }
  }
  function hideWordMask() { const m = document.getElementById('cd-word-mask'); if (m && m.parentNode) m.parentNode.removeChild(m); }

  function filenameFromCD(cd, fallback) {
    if (!cd) return fallback;
    let m = cd.match(/filename\*=UTF-8''([^;]+)/i);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    m = cd.match(/filename="?([^";]+)"?/i);
    return m ? m[1].trim() : fallback;
  }
  function guessExt(ct) {
    if (ct.indexOf('zip') !== -1) return '.zip';
    if (ct.indexOf('wordprocessingml') !== -1) return '.docx';
    return '.doc';
  }

  function csvRow(ord, filename, it, status, err) {
    return { 'מס׳': ord, 'שם קובץ': filename, 'סוג מסמך': it.docType || '', 'תאריך': it.date || '', 'גורם': it.submittedBy || '', 'כותרת': it.title || '', 'סטטוס': status, 'שגיאה': err };
  }
  function setDownloadLabel(text) {
    const b = state.els.download; if (!b) return;
    b.childNodes[0] && (b.childNodes[0].nodeValue = text + ' ');
  }
  function finishRun() { stopKeepAlive(); state.busy = false; state.cancel = false; setDownloadLabel('הורד'); refreshCount(); }

  // Binary (PDF/Word/CSV bytes) does NOT survive chrome.runtime.sendMessage to
  // the service worker — it arrives empty, which silently produced EMPTY files
  // in Drive / on the server. Base64-encode any `bytes` field here and decode it
  // in the SW (see b64ToU8 there).
  function u8ToB64(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function sendToSW(message) {
    if (message && (message.bytes instanceof ArrayBuffer || ArrayBuffer.isView(message.bytes))) {
      try {
        message = Object.assign({}, message, { bytesB64: u8ToB64(message.bytes) });
        delete message.bytes;
      } catch (e) { /* fall through with original */ }
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (resp) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(resp || { ok: false, error: 'no response' });
        });
      } catch (e) { resolve({ ok: false, error: e.message || String(e) }); }
    });
  }

  // Candidate argument "recipes" for the document postback. The adapter's
  // derived arg (from the page's rendered anchors) is tried first and is
  // correct for most folders; the rest are empirical fallbacks for folders
  // that render no anchors (e.g. פרוטוקולים → bare DocumentID). Once a recipe
  // succeeds for the first document, it's locked for the rest of the run.
  function argRecipes(item) {
    const r = item._raw || {};
    const list = [];
    if (item.postbackArg) list.push({ k: 'derived', arg: item.postbackArg });
    if (r.DocumentID != null) { list.push({ k: 'DocumentID', arg: String(r.DocumentID) }); list.push({ k: 'DocumentID&1', arg: r.DocumentID + '&1' }); }
    if (r.EntityID != null) list.push({ k: 'EntityID', arg: String(r.EntityID) });
    if (r.CaseID != null && r.DocumentID != null) { list.push({ k: 'CaseID&DocumentID', arg: r.CaseID + '&' + r.DocumentID }); list.push({ k: 'CaseID&DocumentID&1', arg: r.CaseID + '&' + r.DocumentID + '&1' }); }
    // de-dup by arg
    const seen = new Set(); return list.filter((x) => x.arg && !seen.has(x.arg) && seen.add(x.arg));
  }

  function buildArgByRecipe(item, recipeKey) {
    const found = argRecipes(item).find((x) => x.k === recipeKey);
    return found ? found.arg : (item.postbackArg || '');
  }

  async function postDocument(item, arg) {
    const form = document.forms[0];
    const body = new URLSearchParams();
    form.querySelectorAll('input[type=hidden]').forEach((inp) => body.append(inp.name, inp.value || ''));
    body.set('__EVENTTARGET', item.postbackTarget || '_ctl0:btnDocument');
    body.set('__EVENTARGUMENT', arg);
    const res = await fetchT(form.action, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (res.status === 401) throw new Error('SESSION_EXPIRED');
    const html = await res.text();
    if (/nidp\/saml2|login\.gov\.il|does not support JavaScript, press the Continue/i.test(html)) throw new Error('SESSION_EXPIRED');
    const m = html.match(/DocumentNumber=([0-9a-f]{32})/i);
    return m ? m[1] : '';
  }

  // Resolve the DocumentNumber. If we've already locked a recipe, use it.
  // Otherwise probe candidate recipes until one yields a DocumentNumber and
  // lock it for subsequent documents.
  async function fetchDocumentNumber(item) {
    if (state.recipe) {
      return await postDocument(item, buildArgByRecipe(item, state.recipe));
    }
    const cands = argRecipes(item);
    for (const c of cands) {
      const dn = await postDocument(item, c.arg);
      if (dn) { state.recipe = c.k; return dn; }
    }
    return '';
  }

  async function fetchAllImages(dn) {
    // The viewer endpoint lives under the CURRENT portal's application root —
    // "/NGCS.Web.Site" on the public site, "/Ngcs.Web.Secured" on the
    // authenticated ones. Matching only *.web.secured sent every public-portal
    // request to a path that host doesn't serve; its WAF answered with a block
    // page, so no document was ever fetched and the run fell into the cleanup
    // cooldown as if the court had throttled us.
    const base = (CD.appRoot && CD.appRoot()) || '/Ngcs.Web.Secured';
    const res = await fetchT(base + '/Viewer/NGCSViewerPage.aspx/GetAllImages', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ documentNumber: dn, startPage: 1 }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    // A 200 that isn't JSON means the site answered with a page, not the viewer
    // API — say so, instead of letting it look like an ordinary failure.
    const text = await res.text();
    if (!/^\s*[{[]/.test(text)) {
      throw new Error(/חסימת בקשה|Request Rejected/i.test(text) ? 'REQUEST_BLOCKED' : 'NOT_JSON');
    }
    let d = JSON.parse(text).d;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) {} }
    if (typeof d === 'number') throw new Error('קוד שרת ' + d);
    return Array.isArray(d) ? d : [];
  }

  function toDataUrl(raw) {
    let s = String(raw || '').trim();
    if (s.charAt(0) === '<') { const m = s.match(/src\s*=\s*["']([^"']+)["']/i); if (m) s = m[1]; }
    s = s.replace(/data:image\/\.([a-z0-9]+)/i, 'data:image/$1');
    if (s.indexOf('data:') === 0) return s;
    if (s.indexOf('base64,') >= 0) return 'data:image/png;base64,' + s.split('base64,').pop();
    if (s.startsWith('/9j/')) return 'data:image/jpeg;base64,' + s;
    return 'data:image/png;base64,' + s;
  }
  // Bounded, like every network call: a data URL the decoder neither accepts
  // nor rejects would otherwise leave this promise pending forever and freeze
  // the whole run with no error to report.
  function loadImg(dataUrl) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      let done = false;
      const settle = (fn, arg) => { if (done) return; done = true; clearTimeout(timer); fn(arg); };
      const timer = setTimeout(() => settle(reject, new Error('פענוח התמונה נתקע (פסק זמן)')), 30000);
      im.onload = () => settle(resolve, im);
      im.onerror = () => settle(reject, new Error('image decode failed'));
      im.src = dataUrl;
    });
  }
  async function buildPdfBytes(images, ord, total) {
    const pdf = new JsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    for (let i = 0; i < images.length; i++) {
      setStatus('מעבד ' + ord + '/' + total + ': בונה עמוד ' + (i + 1) + '/' + images.length + '…');
      const dataUrl = toDataUrl(images[i]);
      const img = await loadImg(dataUrl);
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const scale = Math.min(pageW / iw, pageH / ih);
      const dw = iw * scale, dh = ih * scale;
      if (i > 0) pdf.addPage();
      pdf.addImage(dataUrl, dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG',
        (pageW - dw) / 2, (pageH - dh) / 2, dw, dh, undefined, 'FAST');
    }
    return pdf.output('arraybuffer');
  }

  // ── helpers ────────────────────────────────────────────────────────────
  function sanitize(name, maxLen) {
    return String(name == null ? '' : name).replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/\s+/g, ' ').trim().slice(0, maxLen || 80);
  }
  // Singular doc-type word for filenames.
  function docTypeWord(label) {
    const map = {
      'החלטות': 'החלטה', 'החלטה': 'החלטה',
      'פסקי דין': 'פסק דין', 'פסק דין': 'פסק דין',
      'פרוטוקולים': 'פרוטוקול', 'פרוטוקול': 'פרוטוקול', 'תמליל': 'תמליל',
      'בקשות': 'בקשה', 'כתבי טענות': 'כתב טענות', 'תצהירים': 'תצהיר',
      'מוצגים': 'מוצג', 'חוות דעת': 'חוות דעת', 'סיכומים': 'סיכומים',
    };
    return map[label] || label || 'מסמך';
  }
  // Normalize any date to YYYY-MM-DD (year first → names sort chronologically).
  function toYmd(d) {
    const s = String(d == null ? '' : d).trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return s.replace(/\//g, '-');
  }
  // Informative base name, DATE FIRST so the files sort chronologically by name:
  // "<YYYY-MM-DD> <label> <caseId>" (e.g. "2025-02-19 החלטה 56708-12-22").
  // <label> is the document's Net HaMishpat name when "name by title" is on,
  // otherwise its type. The date is always prefixed (when known) — including in
  // the name-by-title case, which previously dropped it.
  function infoStem(it, caseId) {
    const ymd = toYmd(it && it.date);
    let label;
    if (state.settings && state.settings.nameByTitle && it && it.title && String(it.title).trim()) {
      label = String(it.title).trim();
    } else {
      label = docTypeWord(it.docType);
    }
    return [ymd, label, caseId].filter(Boolean).join(' ');
  }
  // De-dupe within a run so same-day same-type docs don't overwrite each other.
  const usedNames = Object.create(null);
  function uniqueName(stem, ext) {
    let name = stem + ext, n = 2;
    while (usedNames[name]) { name = stem + ' (' + n + ')' + ext; n++; }
    usedNames[name] = true;
    return name;
  }
  function pdfName(ord, it, caseId, suffix) {
    let stem = infoStem(it, caseId);
    if (suffix) stem += ' ' + suffix;
    return uniqueName(sanitize(stem, 110), '.pdf');
  }
  function toCsv(rows) {
    if (!rows.length) return '﻿';
    const headers = Object.keys(rows[0]);
    const esc = (v) => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [headers.map(esc).join(',')];
    for (const r of rows) lines.push(headers.map((h) => esc(r[h])).join(','));
    return '﻿' + lines.join('\r\n'); // BOM so Excel reads Hebrew UTF-8
  }
  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { try { document.body.removeChild(a); } catch (e) {} URL.revokeObjectURL(url); }, 4000);
  }
})();

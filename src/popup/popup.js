// Cross-browser shim (Firefox: chrome→browser). No-op on Chrome. Inlined
// rather than imported so it runs before anything else in this context.
if (typeof browser !== 'undefined' && browser !== globalThis.chrome) {
  try { globalThis.chrome = browser; } catch (e) {}
}

(function () {
  const $ = (id) => document.getElementById(id);
  const els = {
    local: $('dest-local'), server: $('dest-server'), drive: $('dest-drive'),
    apiEndpoint: $('api-endpoint'), apiKey: $('api-key'),
    apiKeySaved: $('api-key-saved'), apiKeyReplace: $('api-key-replace'), apiKeyDelete: $('api-key-delete'), apiKeyNote: $('api-key-note'), apiSave: $('api-save'), apiTest: $('api-test'), apiStatus: $('api-status'),
    apiCard: $('api-card'), driveCard: $('drive-card'),
    driveConnect: $('drive-connect'), driveDisconnect: $('drive-disconnect'), driveStatus: $('drive-status'), driveSkip: $('drive-skip'),
    driveSkipRow: $('drive-skip-row'), driveTargetName: $('drive-target-name'),
    openOptions: $('open-options'), openAbout: $('open-about'),
    tabDocs: $('tab-documents'), tabHearings: $('tab-hearings'), profileTag: $('profile-tag'),
  };

  // Active profile: 'documents' (top-level settings) or 'hearings'
  // (settings.hearings). Drive *connect* (OAuth) is account-level and stays
  // global; everything else (destinations, API endpoint/key, target folder,
  // dedupe) is per-profile. dedupe applies to documents only.
  let activeProfile = 'documents';
  let settings = null;

  function setStatus(el, text, cls) { el.textContent = text; el.className = 'pu-status' + (cls ? ' ' + cls : ''); }
  function reflect() {
    els.apiCard.classList.toggle('disabled', !els.server.checked);
    els.driveCard.classList.toggle('disabled', !els.drive.checked);
    // Dedupe is documents-only.
    if (els.driveSkipRow) els.driveSkipRow.style.display = (activeProfile === 'documents') ? '' : 'none';
  }
  function originPattern(url) { try { return new URL(url).origin + '/*'; } catch (e) { return null; } }
  function reqPerm(url) {
    const pat = originPattern(url);
    if (!pat) return Promise.resolve(true);
    return new Promise((res) => chrome.permissions.request({ origins: [pat] }, (g) => res(g)));
  }

  function prof() { return window.CD.getProfile(settings, activeProfile); }

  // Masked API-key field: the stored key never comes back to the popup.
  const keyField = window.CD.bindApiKeyField(
    { savedRow: els.apiKeySaved, input: els.apiKey, replaceBtn: els.apiKeyReplace, deleteBtn: els.apiKeyDelete, note: els.apiKeyNote },
    {
      profile: () => activeProfile,
      onChanged: async (r) => {
        settings = await window.CD.getSettings(); renderProfile();
        setStatus(els.apiStatus, (r && r.ok) ? '✓ נמחק' : 'מחיקה נכשלה', (r && r.ok) ? 'ok' : 'err');
      },
    });

  // Render the current profile's values into the shared inputs.
  function renderProfile() {
    const p = prof();
    els.local.checked = !!p.destinations.localZip;
    els.server.checked = !!p.destinations.server;
    els.drive.checked = !!p.destinations.drive;
    els.apiEndpoint.value = p.server.endpoint || '';
    keyField.render(p.server);
    els.driveSkip.checked = activeProfile === 'documents' ? !!(p.dedupe && p.dedupe.driveSkipExisting) : false;
    if (els.driveTargetName) els.driveTargetName.textContent = p.drive.folderName || 'מסמכי נט המשפט';
    if (els.profileTag) els.profileTag.textContent = activeProfile === 'documents' ? 'מסמכים' : 'דיונים';
    els.tabDocs.classList.toggle('pu-tab--active', activeProfile === 'documents');
    els.tabHearings.classList.toggle('pu-tab--active', activeProfile === 'hearings');
    reflect();
  }

  // Persist a partial config to the active profile, then refresh local copy.
  function saveProfile(partial) {
    const patch = window.CD.profilePatch(activeProfile, partial);
    return window.CD.saveSettings(patch).then((merged) => { settings = merged; });
  }

  // Load settings once.
  window.CD.getSettings().then((s) => { settings = s; renderProfile(); });

  // Tab switching — reload from storage so unsaved text edits don't bleed
  // across profiles (matches the explicit-save model for API/folder).
  function switchProfile(name) {
    if (name === activeProfile) return;
    activeProfile = name;
    window.CD.getSettings().then((s) => { settings = s; renderProfile(); });
  }
  els.tabDocs.addEventListener('click', () => switchProfile('documents'));
  els.tabHearings.addEventListener('click', () => switchProfile('hearings'));

  // Destinations persist immediately on toggle (to the active profile).
  function saveDests() {
    saveProfile({ destinations: { localZip: els.local.checked, server: els.server.checked, drive: els.drive.checked } });
    reflect();
  }
  els.local.addEventListener('change', saveDests);
  els.server.addEventListener('change', saveDests);
  els.drive.addEventListener('change', saveDests);

  // Save API (active profile).
  els.apiSave.addEventListener('click', async () => {
    const ep = els.apiEndpoint.value.trim();
    if (ep) { const ok = await reqPerm(ep); if (!ok) { setStatus(els.apiStatus, 'נדרשת הרשאה לכתובת', 'err'); return; } }
    await saveProfile({ server: { endpoint: ep } });
    const k = await keyField.commit(); // encrypted by the service worker
    settings = await window.CD.getSettings(); renderProfile();
    if (!k.ok) { setStatus(els.apiStatus, 'המפתח לא נשמר: ' + (k.error || '').slice(0, 40), 'err'); return; }
    setStatus(els.apiStatus, '✓ נשמר', 'ok');
    setTimeout(() => setStatus(els.apiStatus, ''), 2000);
  });

  // Test API (active profile's endpoint).
  els.apiTest.addEventListener('click', async () => {
    const ep = els.apiEndpoint.value.trim();
    if (!ep) { setStatus(els.apiStatus, 'הזן כתובת', 'err'); return; }
    if (!(await reqPerm(ep))) { setStatus(els.apiStatus, 'נדרשת הרשאה', 'err'); return; }
    setStatus(els.apiStatus, 'בודק…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/testServer', profile: activeProfile, endpoint: ep, apiKey: keyField.pendingKey() }, (r) => {
      if (chrome.runtime.lastError) { setStatus(els.apiStatus, 'שגיאה', 'err'); return; }
      if (r && r.ok) setStatus(els.apiStatus, '✓ הגיע (' + r.status + ')', 'ok');
      else setStatus(els.apiStatus, 'נכשל: ' + ((r && r.error) || '').slice(0, 24), 'err');
    });
  });

  // Connect Google — account-level (shared by both profiles). BASIC scope only
  // (drive.file): no "unverified app" warning. SW auto-creates the default
  // folder "מסמכי נט המשפט" and patches it into both profiles.
  els.driveConnect.addEventListener('click', () => {
    setStatus(els.driveStatus, 'פותח הזדהות…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/driveConnect' }, async (r) => {
      if (chrome.runtime.lastError) { setStatus(els.driveStatus, 'שגיאה: ' + chrome.runtime.lastError.message, 'err'); return; }
      if (r && r.ok) {
        setStatus(els.driveStatus, '✓ מחובר' + (r.email ? ' (' + r.email + ')' : ''), 'ok');
        try { settings = await window.CD.getSettings(); renderProfile(); } catch (e) {}
      } else {
        setStatus(els.driveStatus, 'נכשל: ' + ((r && r.error) || 'ראה SETUP.md').slice(0, 30), 'err');
      }
    });
  });

  if (els.driveDisconnect) els.driveDisconnect.addEventListener('click', () => {
    setStatus(els.driveStatus, 'מנתק…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/disconnectGoogle' }, (r) => {
      if (chrome.runtime.lastError) { setStatus(els.driveStatus, 'שגיאה: ' + chrome.runtime.lastError.message, 'err'); return; }
      setStatus(els.driveStatus, '✓ החשבון נותק. בהתחברות הבאה תתבקש/י לבחור חשבון מחדש.', 'muted');
    });
  });

  // Persist the dedupe toggle immediately (documents only).
  els.driveSkip.addEventListener('change', () => {
    if (activeProfile === 'documents') saveProfile({ dedupe: { driveSkipExisting: els.driveSkip.checked } });
  });

  // ---- Drive folder browser ----
  const fb = {
    browse: $('drive-browse'), panel: $('drive-browser'), bc: $('drive-bc'),
    list: $('drive-list'), pick: $('drive-pick'), close: $('drive-browse-close'),
    status: $('drive-browse-status'),
    newBtn: $('drive-newfolder'), newRow: $('drive-new-row'), newName: $('drive-new-name'), newCreate: $('drive-new-create'),
  };
  let fbStack = [{ id: 'root', name: 'My Drive' }];
  const fbCurrent = () => fbStack[fbStack.length - 1];

  function fbRenderBc() {
    fb.bc.innerHTML = '';
    fbStack.forEach((node, i) => {
      if (i) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; fb.bc.appendChild(s); }
      const a = document.createElement('a'); a.textContent = node.name;
      a.addEventListener('click', () => { fbStack = fbStack.slice(0, i + 1); fbLoad(); });
      fb.bc.appendChild(a);
    });
    // The pick button always names the folder you're currently inside.
    fb.pick.textContent = 'בחר את "' + fbCurrent().name + '"';
  }
  function fbLoad() {
    fbRenderBc();
    fb.newRow.hidden = true;
    fb.list.innerHTML = '<li class="empty">טוען…</li>';
    const cur = fbCurrent();
    chrome.runtime.sendMessage({ type: 'cd/driveListFolders', parentId: cur.id === 'root' ? '' : cur.id }, (resp) => {
      if (chrome.runtime.lastError) { fb.list.innerHTML = ''; setStatus(fb.status, 'שגיאה', 'err'); return; }
      if (!resp || !resp.ok) { fb.list.innerHTML = ''; setStatus(fb.status, ((resp && resp.error) || 'התחבר ל־Google תחילה').slice(0, 40), 'err'); return; }
      setStatus(fb.status, '');
      const folders = resp.folders || [];
      fb.list.innerHTML = '';
      if (!folders.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'אין תת־תיקיות כאן — אפשר ליצור חדשה'; fb.list.appendChild(li); return; }
      folders.forEach((f) => {
        const li = document.createElement('li');
        const nm = document.createElement('span'); nm.className = 'fb-name'; nm.textContent = f.name;
        nm.title = 'פתח את "' + f.name + '" (כניסה לתת־תיקיות)';
        nm.addEventListener('click', () => { fbStack.push({ id: f.id, name: f.name }); fbLoad(); });
        const sel = document.createElement('button');
        sel.type = 'button'; sel.className = 'fb-pick'; sel.textContent = '✓ בחר';
        sel.title = 'שמור את "' + f.name + '" כתיקיית היעד';
        sel.addEventListener('click', async (e) => {
          e.stopPropagation();
          await saveProfile({ drive: { folderId: f.id, folderName: f.name } });
          if (els.driveTargetName) els.driveTargetName.textContent = f.name;
          fb.panel.hidden = true;
        });
        li.appendChild(nm); li.appendChild(sel);
        fb.list.appendChild(li);
      });
    });
  }
  // The browse button triggers the FULL OAuth grant first (drive.file +
  // drive.metadata.readonly), so the picker can list folders the user already
  // owns. The "unverified app" warning will appear here — that's expected and
  // matches the warning text we showed in the "אפשרויות מתקדמות" disclosure.
  const advancedStatus = document.getElementById('drive-advanced-status');
  fb.browse.addEventListener('click', () => {
    if (advancedStatus) setStatus(advancedStatus, 'מבקש הרשאה…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/driveConnectFull' }, (resp) => {
      if (chrome.runtime.lastError) {
        if (advancedStatus) setStatus(advancedStatus, 'שגיאה: ' + chrome.runtime.lastError.message, 'err');
        return;
      }
      if (!resp || !resp.ok) {
        if (advancedStatus) setStatus(advancedStatus, 'נכשל / בוטל: ' + ((resp && resp.error) || '').slice(0, 40), 'err');
        return;
      }
      if (advancedStatus) setStatus(advancedStatus, '✓ אושר', 'ok');
      const willShow = fb.panel.hidden;
      fb.panel.hidden = !willShow;
      if (willShow) { fbStack = [{ id: 'root', name: 'My Drive' }]; fbLoad(); }
    });
  });
  fb.close.addEventListener('click', () => { fb.panel.hidden = true; });
  fb.pick.addEventListener('click', async () => {
    const cur = fbCurrent();
    const id = cur.id === 'root' ? '' : cur.id;
    await saveProfile({ drive: { folderId: id, folderName: cur.name } });
    if (els.driveTargetName) els.driveTargetName.textContent = cur.name;
    fb.panel.hidden = true;
  });

  // Create a new sub-folder in the current location.
  fb.newBtn.addEventListener('click', () => {
    fb.newRow.hidden = !fb.newRow.hidden;
    if (!fb.newRow.hidden) { fb.newName.value = ''; fb.newName.focus(); }
  });
  function createFolder() {
    const name = (fb.newName.value || '').trim();
    if (!name) { fb.newName.focus(); return; }
    const cur = fbCurrent();
    setStatus(fb.status, 'יוצר תיקייה…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/driveEnsureFolder', parentId: cur.id === 'root' ? '' : cur.id, name }, (r) => {
      if (chrome.runtime.lastError || !r || !r.ok) { setStatus(fb.status, 'יצירה נכשלה: ' + ((r && r.error) || '').slice(0, 30), 'err'); return; }
      fb.newRow.hidden = true;
      // Enter the new folder so the user can pick it or go deeper.
      fbStack.push({ id: r.id, name: r.name || name });
      fbLoad();
    });
  }
  fb.newCreate.addEventListener('click', createFolder);
  fb.newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') createFolder(); });

  // Links
  if (els.openOptions) els.openOptions.addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  els.openAbout.addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: 'https://www.z-g.co.il/court-downloader' }); });
})();

// ── Google Calendar tab (popup) ─────────────────────────────────────────────
// Mirrors the options "יומן Google" tab so the litigant-calendar sync can be
// configured straight from the toolbar popup. Persists settings.calendarSync.
(function () {
  const $ = (id) => document.getElementById(id);
  const el = {
    tabDocs: $('tab-documents'), tabHearings: $('tab-hearings'), tabCal: $('tab-calendar'),
    viewProfile: $('pu-view-profile'), viewCalendar: $('pu-view-calendar'), profileTag: $('profile-tag'),
    connect: $('cal-connect'), connectStatus: $('cal-connect-status'),
    select: $('cal-select'), newcal: $('cal-newcal'), pickStatus: $('cal-pick-status'),
    months: $('cal-months'),
    tplTitle: $('cal-tpl-title'), tplLocation: $('cal-tpl-location'), tplDesc: $('cal-tpl-desc'),
    save: $('cal-save'), saveStatus: $('cal-save-status'),
  };
  if (!el.tabCal) return;

  let cs = null, calendars = null;
  function st(node, text, cls) { if (node) { node.textContent = text; node.className = 'pu-status' + (cls ? ' ' + cls : ''); } }
  function opt(v, l) { const o = document.createElement('option'); o.value = v; o.textContent = l; return o; }

  function showCalendar() {
    el.viewProfile.hidden = true; el.viewCalendar.hidden = false;
    el.tabDocs.classList.remove('pu-tab--active'); el.tabHearings.classList.remove('pu-tab--active');
    el.tabCal.classList.add('pu-tab--active');
  }
  function showProfile() {
    el.viewCalendar.hidden = true; el.viewProfile.hidden = false;
    el.tabCal.classList.remove('pu-tab--active');
  }
  el.tabCal.addEventListener('click', showCalendar);
  el.tabDocs.addEventListener('click', showProfile);
  el.tabHearings.addEventListener('click', showProfile);

  function renderSelect() {
    const sel = el.select; if (!sel) return;
    // Preserve what's on screen across a rebuild. Resetting to the SAVED id
    // silently discarded an unsaved choice: pick a calendar (or create one),
    // press "התחבר וטען יומנים" again, and it jumped back to the old target.
    const onScreen = sel.value;
    sel.innerHTML = '';
    if (Array.isArray(calendars)) {
      if (!calendars.length) sel.appendChild(opt('', 'אין יומנים זמינים'));
      calendars.forEach((c) => sel.appendChild(opt(c.id, c.summary + (c.primary ? ' (ראשי)' : ''))));
    } else {
      if (cs && cs.calendarId) sel.appendChild(opt(cs.calendarId, cs.calendarName || cs.calendarId));
      sel.appendChild(opt('', 'לחץ "התחבר וטען יומנים"…'));
    }
    sel.value = pickValue(sel, onScreen);
  }
  // Keep the on-screen choice when it still exists, else the saved one, else
  // the first calendar. Never silently move the user to a different calendar.
  function pickValue(sel, onScreen) {
    const has = (v) => !!v && Array.prototype.some.call(sel.options, (o) => o.value === v);
    if (has(onScreen)) return onScreen;
    if (has(cs && cs.calendarId)) return cs.calendarId;
    return (sel.options[0] && sel.options[0].value) || '';
  }
  function renderConfig() {
    el.months.value = (cs && cs.monthsAhead) || 12;
    el.tplTitle.value = (cs && cs.titleTemplate != null) ? cs.titleTemplate : '{caseId} {caseName}';
    el.tplLocation.value = (cs && cs.locationTemplate != null) ? cs.locationTemplate : '{court}';
    el.tplDesc.value = (cs && cs.descriptionTemplate != null) ? cs.descriptionTemplate : 'שופט: {judge}';
    renderSelect();
  }

  window.CD.getSettings().then((s) => { cs = s.calendarSync || {}; renderConfig(); });

  el.connect.addEventListener('click', () => {
    st(el.connectStatus, 'מתחבר…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/calConnect' }, (r) => {
      if (chrome.runtime.lastError) { st(el.connectStatus, 'שגיאה: ' + chrome.runtime.lastError.message, 'err'); return; }
      if (!r || !r.ok) { st(el.connectStatus, 'נכשל: ' + ((r && r.error) || 'ראה SETUP.md'), 'err'); return; }
      st(el.connectStatus, '✓ מחובר — טוען יומנים…', 'ok');
      chrome.runtime.sendMessage({ type: 'cd/calListCalendars' }, (lr) => {
        if (chrome.runtime.lastError) { st(el.connectStatus, 'שגיאת טעינה', 'err'); return; }
        if (!lr || !lr.ok) {
          const err = String((lr && lr.error) || '');
          if (/403|disabled|has not been used|PERMISSION_DENIED/i.test(err)) {
            el.connectStatus.className = 'pu-status err';
            el.connectStatus.innerHTML = 'Calendar API אינו מופעל. <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=548153685379" target="_blank" rel="noopener">הפעל כאן</a> ואז נסה שוב.';
          } else { st(el.connectStatus, 'נכשל: ' + err.slice(0, 60), 'err'); }
          return;
        }
        calendars = lr.calendars || [];
        renderSelect();
        st(el.connectStatus, '✓ נטענו ' + calendars.length + ' יומנים.', 'ok');
      });
    });
  });

  el.newcal.addEventListener('click', () => {
    const name = window.prompt('שם היומן החדש ב-Google Calendar:', 'דיונים — נט המשפט');
    if (!name) return;
    st(el.pickStatus, 'יוצר…', 'muted');
    chrome.runtime.sendMessage({ type: 'cd/calCreateCalendar', summary: name }, (r) => {
      if (chrome.runtime.lastError || !r || !r.ok) { st(el.pickStatus, 'נכשל: ' + ((r && r.error) || ''), 'err'); return; }
      if (!Array.isArray(calendars)) calendars = [];
      calendars.push({ id: r.id, summary: r.summary || name, primary: false });
      renderSelect(); el.select.value = r.id;
      st(el.pickStatus, '✓ נוצר. לחץ שמור.', 'ok');
    });
  });

  el.save.addEventListener('click', async () => {
    const selectedId = el.select.value;
    const selLabel = el.select.options[el.select.selectedIndex] ? el.select.options[el.select.selectedIndex].textContent : '';
    let months = parseInt(el.months.value, 10); if (!(months >= 1 && months <= 36)) months = 12;
    const merged = await window.CD.saveSettings({ calendarSync: {
      calendarId: selectedId || (cs && cs.calendarId) || '',
      calendarName: selectedId ? selLabel : (cs && cs.calendarName) || '',
      monthsAhead: months,
      titleTemplate: el.tplTitle.value,
      locationTemplate: el.tplLocation.value,
      descriptionTemplate: el.tplDesc.value,
    } });
    cs = merged.calendarSync;
    st(el.saveStatus, '✓ נשמר', 'ok');
    setTimeout(() => st(el.saveStatus, ''), 2000);
  });
})();

// ── Advanced (מתקדם) tab: appearance settings, in-popup replacement for the ──
// standalone options page. Owns the authoritative view/active-tab switch because
// it's the last handler registered on every tab, so it has the final say over
// the per-feature IIFEs above (which predate this 4th tab). Persists settings.ui.
(function () {
  const $ = (id) => document.getElementById(id);
  const tabs = {
    documents: $('tab-documents'), hearings: $('tab-hearings'),
    calendar: $('tab-calendar'), bulk: $('tab-bulk'), advanced: $('tab-advanced'),
  };
  const views = {
    profile: $('pu-view-profile'), calendar: $('pu-view-calendar'),
    bulk: $('pu-view-bulk'), advanced: $('pu-view-advanced'),
  };
  if (!tabs.advanced || !views.advanced) return;

  // documents & hearings share the profile view; the rest each own one.
  function show(which) {
    const isProfile = which === 'documents' || which === 'hearings';
    views.profile.hidden = !isProfile;
    views.calendar.hidden = which !== 'calendar';
    if (views.bulk) views.bulk.hidden = which !== 'bulk';
    views.advanced.hidden = which !== 'advanced';
    tabs.documents.classList.toggle('pu-tab--active', which === 'documents');
    tabs.hearings.classList.toggle('pu-tab--active', which === 'hearings');
    tabs.calendar.classList.toggle('pu-tab--active', which === 'calendar');
    if (tabs.bulk) tabs.bulk.classList.toggle('pu-tab--active', which === 'bulk');
    tabs.advanced.classList.toggle('pu-tab--active', which === 'advanced');
  }
  tabs.documents.addEventListener('click', () => show('documents'));
  tabs.hearings.addEventListener('click', () => show('hearings'));
  tabs.calendar.addEventListener('click', () => show('calendar'));
  if (tabs.bulk) tabs.bulk.addEventListener('click', () => show('bulk'));
  tabs.advanced.addEventListener('click', () => show('advanced'));

  // Appearance controls (mirror the options "מראה" card) → settings.ui.
  const clownhat = $('ui-clownhat'), mode = $('ui-mode'), status = $('adv-status');
  function st(text, cls) { if (status) { status.textContent = text || ''; status.className = 'pu-status' + (cls ? ' ' + cls : ''); } }
  window.CD.getSettings().then((s) => {
    const ui = s.ui || {};
    if (clownhat) clownhat.checked = ui.showClownHat !== false;
    if (mode) mode.value = ui.floating ? 'floating' : 'inline';
  });
  function saveUi() {
    window.CD.saveSettings({ ui: {
      showClownHat: !!(clownhat && clownhat.checked),
      floating: !!(mode && mode.value === 'floating'),
    } }).then(() => { st('✓ נשמר', 'ok'); setTimeout(() => st(''), 1500); });
  }
  if (clownhat) clownhat.addEventListener('change', saveUi);
  if (mode) mode.addEventListener('change', saveUi);
})();

// ── Quick-open a case: parse a free-form "מספר תיק" and ask the active court ──
// tab's content script to fill the site's locator bar and click "אתר".
(function () {
  const input = document.getElementById('qo-input');
  const type = document.getElementById('qo-type');
  const go = document.getElementById('qo-go');
  const status = document.getElementById('qo-status');
  if (!input || !go) return;
  const NUMBER_PLACEHOLDER = input.placeholder;
  // Same closed "סוג תיק מקור" list the in-page panel offers.
  if (type && window.CD && window.CD.EXTERNAL_CASE_TYPES) {
    window.CD.EXTERNAL_CASE_TYPES.forEach((t) => {
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.label;
      type.appendChild(o);
    });
    type.addEventListener('change', () => {
      input.placeholder = type.value ? 'מספר תיק מקור' : NUMBER_PLACEHOLDER;
      type.classList.toggle('is-picked', !!type.value);
    });
  }
  function st(text, cls) {
    if (!status) return;
    status.hidden = !text;
    status.textContent = text || '';
    status.className = 'pu-status' + (cls ? ' ' + cls : '');
  }
  function run() {
    const text = (input.value || '').trim();
    if (!text) { input.focus(); return; }
    const externalType = type ? type.value : '';
    let parts = null;
    if (!externalType) {
      parts = window.CD && window.CD.parseCaseLocator ? window.CD.parseCaseLocator(text) : null;
      if (!parts) { st('מספר תיק לא תקין. דוגמה: 39163-07-22', 'err'); return; }
    }
    st(externalType ? 'מחפש תיק מקור ' + text + '…' : 'פותח תיק ' + parts.canonical + '…', 'muted');
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) { st('לא נמצאה לשונית פעילה.', 'err'); return; }
      const url = tab.url || '';
      // Both Net HaMishpat domains — the public portal carries the same locator
      // bar and the same "תיקים לפי מס' תיק מקור" screen as the secured one.
      if (url && !/^https:\/\/([a-z0-9-]+\.)*court\.gov\.il\//i.test(url)) {
        st('פתח/י תחילה עמוד בנט המשפט ואז נסה/י שוב.', 'err');
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: 'cd/quickOpenCase', text: text, externalType: externalType }, (resp) => {
        if (chrome.runtime.lastError) { st('רענן/י את עמוד נט המשפט (F5) ונסה/י שוב.', 'err'); return; }
        if (resp && resp.ok) window.close();       // the tab navigates to the case
        else st((resp && resp.error) || 'האיתור נכשל.', 'err');
      });
    });
  }
  go.addEventListener('click', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
})();

// ── "תיקי מקור" tab: paste a list of source-case numbers (פל"א and friends) ──
// and get one row per court case found. The search itself can only be done by
// walking the portal's own screen, so the work happens in the open Net HaMishpat
// tab (content/ext-bulk.js) and the job + results live in chrome.storage.local —
// which is why closing this popup doesn't interrupt anything.
(function () {
  const $ = (id) => document.getElementById(id);
  const typeSel = $('bulk-type'), input = $('bulk-input'), runBtn = $('bulk-run');
  const stopBtn = $('bulk-stop'), status = $('bulk-status');
  const card = $('bulk-results-card'), tbody = $('bulk-table') && $('bulk-table').querySelector('tbody');
  const count = $('bulk-count');
  if (!typeSel || !input || !runBtn) return;
  const JOB_KEY = 'cd_bulk_job';
  let job = null;

  (window.CD.EXTERNAL_CASE_TYPES || []).forEach((t) => {
    const o = document.createElement('option');
    o.value = t.id; o.textContent = t.label;
    typeSel.appendChild(o);
  });
  typeSel.value = '2';   // תיק משטרתי (פל"א) — what this is overwhelmingly used for

  function st(text, cls) {
    if (!status) return;
    status.textContent = text || '';
    status.className = 'pu-status' + (cls ? ' ' + cls : '');
  }
  // One token per line / comma / semicolon. Slashes are part of the number, so
  // they are never treated as separators.
  function parseNumbers(text) {
    const seen = new Set();
    return String(text || '').split(/[\r\n,;\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && !seen.has(s) && seen.add(s));
  }

  function render() {
    const rows = (job && job.rows) || [];
    if (card) card.hidden = !rows.length;
    if (count) count.textContent = rows.filter((r) => r.caseNumber).length + ' תיקים';
    if (tbody) {
      tbody.textContent = '';
      rows.forEach((r) => {
        const tr = document.createElement('tr');
        [r.source, r.caseType, r.caseNumber, r.court, r.status].forEach((v) => {
          const td = document.createElement('td');
          td.textContent = v || '';
          tr.appendChild(td);
        });
        if (!r.caseNumber) tr.className = 'is-empty';
        tbody.appendChild(tr);
      });
    }
    const running = job && job.state === 'running';
    runBtn.disabled = !!running;
    if (stopBtn) stopBtn.hidden = !running;
    if (!job) st('');
    else if (running) st('מריץ ' + job.doneCount + ' מתוך ' + job.total + '…', 'muted');
    else if (job.state === 'done') st('✓ הסתיים — ' + job.total + ' תיקי מקור', 'ok');
    else if (job.state === 'stopped') st('ההרצה נעצרה (' + job.doneCount + ' מתוך ' + job.total + ')');
    else if (job.state === 'error') st(job.error || 'ההרצה נכשלה.', 'err');
  }

  function load() {
    chrome.storage.local.get(JOB_KEY, (out) => { job = (out && out[JOB_KEY]) || null; render(); });
  }
  load();
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch[JOB_KEY]) { job = ch[JOB_KEY].newValue || null; render(); }
  });

  runBtn.addEventListener('click', () => {
    const numbers = parseNumbers(input.value);
    if (!numbers.length) { st('הדבק/י לפחות מספר תיק מקור אחד.', 'err'); input.focus(); return; }
    const t = window.CD.externalCaseType(typeSel.value);
    if (!t) { st('בחר/י סוג תיק מקור.', 'err'); return; }
    const fresh = {
      token: 'b' + Math.random().toString(36).slice(2) + Date.now().toString(36),
      type: t.id, typeLabel: t.label,
      queue: numbers.slice(1), current: numbers[0], phase: 'number',
      rows: [], total: numbers.length, doneCount: 0,
      state: 'running', at: Date.now(),
    };
    chrome.tabs.query({ active: true, currentWindow: true }, (tp) => {
      const tab = tp && tp[0];
      if (!tab || !tab.id || !/^https:\/\/([a-z0-9-]+\.)*court\.gov\.il\//i.test(tab.url || '')) {
        st('פתח/י תחילה עמוד בנט המשפט בלשונית הפעילה.', 'err');
        return;
      }
      st('מתחיל…', 'muted');
      chrome.tabs.sendMessage(tab.id, { type: 'cd/bulkStart', job: fresh }, (resp) => {
        if (chrome.runtime.lastError) { st('רענן/י את עמוד נט המשפט (F5) ונסה/י שוב.', 'err'); return; }
        if (!resp || !resp.ok) st((resp && resp.error) || 'ההרצה לא התחילה.', 'err');
      });
    });
  });

  if (stopBtn) stopBtn.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tp) => {
      const tab = tp && tp[0];
      if (tab && tab.id) chrome.tabs.sendMessage(tab.id, { type: 'cd/bulkStop' }, () => void chrome.runtime.lastError);
      // The tab may be gone or on another site — stop the job from here too.
      chrome.storage.local.get(JOB_KEY, (out) => {
        const j = out && out[JOB_KEY];
        if (j && j.state === 'running') chrome.storage.local.set({ [JOB_KEY]: Object.assign(j, { state: 'stopped' }) });
      });
    });
  });

  const HEADERS = ['תיק מקור', 'סוג תיק', 'מספר תיק', 'שם התיק', 'בעניין', 'בית משפט', 'מצב'];
  function tableRows() {
    return ((job && job.rows) || []).map((r) => ({
      'תיק מקור': r.source, 'סוג תיק': r.caseType, 'מספר תיק': r.caseNumber,
      'שם התיק': r.caseName, 'בעניין': r.interest, 'בית משפט': r.court, 'מצב': r.status,
    }));
  }
  const copyBtn = $('bulk-copy'), csvBtn = $('bulk-csv'), clearBtn = $('bulk-clear');
  // Clipboard, with a fallback: the async Clipboard API needs a secure context
  // and transient user activation, and browsers disagree about when an
  // extension popup has both. execCommand('copy') on a temporary textarea is
  // the universally supported path.
  function copyText(text) {
    function legacy() {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      st(ok ? '✓ הועתק' : 'ההעתקה נכשלה.', ok ? 'ok' : 'err');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => st('✓ הועתק', 'ok'), legacy);
    } else legacy();
  }
  if (copyBtn) copyBtn.addEventListener('click', () => {
    copyText([HEADERS.join('\t')]
      .concat(tableRows().map((r) => HEADERS.map((h) => r[h] || '').join('\t'))).join('\n'));
  });
  if (csvBtn) csvBtn.addEventListener('click', () => {
    const csv = window.CD.buildCsv(HEADERS, tableRows());
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    // Same shape as saveBlob() in the content scripts: the anchor MUST be in
    // the document before it's clicked — Firefox ignores a click on a detached
    // element, so a download triggered this way silently does nothing there.
    const a = document.createElement('a');
    a.href = url;
    a.download = 'תיקי-מקור.csv';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (e) {}
      URL.revokeObjectURL(url);
    }, 4000);
  });
  if (clearBtn) clearBtn.addEventListener('click', () => {
    chrome.storage.local.remove(JOB_KEY, () => { job = null; render(); });
  });
})();

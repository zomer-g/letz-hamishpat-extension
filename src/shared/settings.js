// shared/settings.js — central settings store, shared by content script,
// options page, and service worker. Persisted in chrome.storage.local.
//
// Two independent destination PROFILES:
//   • documents (decisions/pleadings/…) — lives at the TOP LEVEL of the
//     settings object, unchanged, so the existing docs feature keeps working
//     with zero migration.
//   • hearings (מועדי דיון / יומן דיונים) — lives under `hearings`.
//
// Shape:
// {
//   // ── documents profile (top level, legacy layout) ──
//   destinations: { localZip: bool, server: bool, drive: bool },
//   server: { endpoint: string },
//   drive:  { folderId: string, folderName: string },
//   dedupe: { driveSkipExisting: bool },
//   // ── hearings profile ──
//   hearings: {
//     destinations: { localZip: bool, server: bool, drive: bool },
//     server: { endpoint: string },
//     drive:  { folderId: string, folderName: string }
//   }
// }
//
// Use CD.getProfile(settings, name) to read either profile uniformly, and
// CD.profilePatch(name, partial) to build a saveSettings() patch targeting
// the right profile.
//
// The personal-server API key is NOT part of these settings. It is stored
// encrypted by the service worker (cd_api_secrets) and never decrypted outside
// it. What callers here get instead, on each profile's `server`, are two
// read-only flags derived from the non-secret cd_api_key_state record:
//   hasApiKey  — a key is configured for this profile;
//   apiKeyLost — a key was configured but can no longer be decrypted (the
//                user must enter it again).
// getSettings() never returns a key, and saveSettings() never writes one: an
// `apiKey` in a patch is dropped. Keys are set/cleared only by messaging the
// service worker (cd/apiKeySet, cd/apiKeyClear) from an extension page.

(function (root) {
  const KEY_STATE = 'cd_api_key_state';
  const DERIVED = ['apiKey', 'hasApiKey', 'apiKeyLost'];
  const DEFAULTS = {
    // Master on/off switch, toggled live from the "לץ המשפט" header button.
    // When false, every injected widget is hidden across the whole domain
    // (only the toggle itself stays) and the clown hat disappears.
    enabled: true,
    // Document download format on screens that support the native Word export
    // (decisions / judgments / protocols): 'pdf' (built from page images) or
    // 'doc' (the site's own Word/DOC bulk download).
    documentFormat: 'pdf',
    // Word download mode: false = fast (5-doc batches, site filenames, no index);
    // true = slow (one doc per request → informative names + index.csv).
    wordSlowIndex: false,
    // Filename source for per-document downloads (PDF / "Word with index"):
    // false = type + date + case (e.g. "כתב טענות 2025-05-12 12345-06-25");
    // true  = the document's name as shown in Net HaMishpat (e.g. "כתב תביעה").
    nameByTitle: false,
    // "סניגוריה" mode (protocols screen only): each protocol PDF keeps only its
    // FIRST and LAST page. Forces PDF format.
    defenseMode: false,
    destinations: { localZip: true, server: false, drive: false },
    server: { endpoint: '' },
    drive: { folderId: '', folderName: '' },
    // Dedupe: when uploading to Drive, skip documents already present in the
    // target sub-folder (matched by stable document id, not filename).
    dedupe: { driveSkipExisting: true },
    // Separate destination profile for hearing exports.
    hearings: {
      destinations: { localZip: true, server: false, drive: false },
      server: { endpoint: '' },
      drive: { folderId: '', folderName: '' },
    },
    // Google Calendar sync (account-level — one calendar/"layer" for the
    // litigant's hearings). lastSyncAt is epoch ms; lastSyncCount is how many
    // events the last sync pushed. monthsAhead is the default sync window
    // (today … +N months). The three templates control the event shape;
    // placeholders: {caseId} {caseName} {court} {judge} {sittingType}
    // {proceeding} {status} {date} {time} {externalCase} {userList}.
    calendarSync: {
      calendarId: '', calendarName: '',
      lastSyncAt: 0, lastSyncCount: 0,
      monthsAhead: 12,
      titleTemplate: '{caseId} {caseName}',
      locationTemplate: '{court}',
      descriptionTemplate: 'שופט: {judge}',
    },
    // Dedicated Google calendar ("layer") for a JUDGE's hearings — separate from
    // the personal calendarSync above (which is the litigant's own hearings,
    // configured when connecting to Google in options). Created on demand the
    // first time the user syncs a judge's hearings.
    judgeCalSync: { calendarId: '', calendarName: '' },
    // Floating judge-calendar window (content/judge-calendar.js): the last view
    // (day/4day/week/month) and which fields show on each hearing.
    judgeCalendar: {
      view: 'week',
      fields: { time: true, sittingType: true, caseType: true, caseId: true, caseName: true },
    },
    // Appearance (account-level). showClownHat: the jester hat on the site
    // logo (default shown). floating: render the download/export panels inside
    // a single draggable floating window that adapts to the current page's
    // features, instead of embedding them inline in the site UI.
    ui: { showClownHat: true, floating: false },
  };

  function deepMerge(base, over) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (over && typeof over === 'object') {
      for (const k of Object.keys(over)) {
        if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k])) {
          out[k] = deepMerge(base[k] || {}, over[k]);
        } else {
          out[k] = over[k];
        }
      }
    }
    return out;
  }

  function serverOf(obj, profile) {
    if (!obj || typeof obj !== 'object') return null;
    if (profile === 'hearings') return (obj.hearings && typeof obj.hearings === 'object' && obj.hearings.server && typeof obj.hearings.server === 'object') ? obj.hearings.server : null;
    return (obj.server && typeof obj.server === 'object') ? obj.server : null;
  }

  // Deep copy with every key-related field removed from both profiles' server
  // blocks. Applied to everything read for callers and to every patch written.
  function stripSecrets(obj) {
    const out = deepMerge({}, obj || {});
    ['documents', 'hearings'].forEach((p) => {
      const srv = serverOf(out, p);
      if (srv) DERIVED.forEach((k) => { delete srv[k]; });
    });
    return out;
  }

  // Public view: defaults + stored values, no key, plus the two flags. A legacy
  // plaintext key that the service worker hasn't migrated yet still counts as
  // "has a key" — but its value is dropped here, never handed out.
  function view(raw, keyState) {
    const out = deepMerge(DEFAULTS, stripSecrets(raw));
    const st = keyState || {};
    ['documents', 'hearings'].forEach((p) => {
      const legacy = serverOf(raw, p);
      const srv = serverOf(out, p);
      srv.hasApiKey = st[p] === 'set' || !!(legacy && typeof legacy.apiKey === 'string' && legacy.apiKey);
      srv.apiKeyLost = st[p] === 'lost' && !srv.hasApiKey;
    });
    return out;
  }

  function readRaw() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(['cd_settings', KEY_STATE], (data) => {
          resolve({ raw: (data && data.cd_settings) || {}, keyState: (data && data[KEY_STATE]) || {} });
        });
      } catch (e) {
        resolve({ raw: {}, keyState: {} });
      }
    });
  }

  function getSettings() {
    return readRaw().then((r) => view(r.raw, r.keyState));
  }

  // Merge into what is actually stored (not into the public view), so a
  // pre-migration plaintext key left there is not destroyed by an unrelated
  // save before the service worker has encrypted it. The patch itself can
  // never add a key.
  function saveSettings(partial) {
    return readRaw().then((r) => {
      const merged = deepMerge(r.raw, stripSecrets(partial));
      return new Promise((resolve) => {
        chrome.storage.local.set({ cd_settings: merged }, () => resolve(view(merged, r.keyState)));
      });
    });
  }

  // Read a profile's destination config uniformly. name is 'documents'
  // (top level) or 'hearings' (under .hearings). Returns { destinations,
  // server, drive } — always populated from DEFAULTS so callers never hit
  // undefined.
  function getProfile(settings, name) {
    const s = settings || {};
    if (name === 'hearings') {
      const h = s.hearings || {};
      return {
        destinations: Object.assign({}, DEFAULTS.hearings.destinations, h.destinations),
        server: Object.assign({}, DEFAULTS.hearings.server, h.server),
        drive: Object.assign({}, DEFAULTS.hearings.drive, h.drive),
      };
    }
    return {
      destinations: Object.assign({}, DEFAULTS.destinations, s.destinations),
      server: Object.assign({}, DEFAULTS.server, s.server),
      drive: Object.assign({}, DEFAULTS.drive, s.drive),
      dedupe: Object.assign({}, DEFAULTS.dedupe, s.dedupe),
    };
  }

  // Build a saveSettings() patch that targets the right profile location.
  // partial = { destinations?, server?, drive?, dedupe? }.
  function profilePatch(name, partial) {
    if (name === 'hearings') return { hearings: partial };
    return partial;
  }

  root.CD = root.CD || {};
  root.CD.DEFAULT_SETTINGS = DEFAULTS;
  root.CD.getSettings = getSettings;
  root.CD.saveSettings = saveSettings;
  root.CD.getProfile = getProfile;
  root.CD.stripSecrets = stripSecrets;
  root.CD.profilePatch = profilePatch;
})(typeof self !== 'undefined' ? self : globalThis);

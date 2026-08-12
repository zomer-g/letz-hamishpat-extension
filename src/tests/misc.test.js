// Misc invariant tests. The defense-mode slice rule is a pure rule mirrored
// from list-panel.js processOne() (which can't be loaded standalone — it needs
// JSZip/jsPDF/fetch). Kept as an executable spec of the intended behavior.

async function run(t) {
  t.section('defense mode: first+last page slice');
  function defenseSlice(images, defense) {
    if (defense && images.length > 2) return [images[0], images[images.length - 1]];
    return images;
  }
  {
    const out = defenseSlice(['a', 'b', 'c', 'd', 'e'], true);
    t.eq('5 pages → 2', out.length, 2);
    t.eq('keeps first', out[0], 'a');
    t.eq('keeps last', out[1], 'e');
  }
  t.eq('2 pages unchanged', defenseSlice(['a', 'b'], true).length, 2);
  t.eq('1 page unchanged', defenseSlice(['a'], true).length, 1);
  t.eq('defense off → full', defenseSlice(['a', 'b', 'c'], false).length, 3);

  // ── Firefox: where a vendored UMD library lands ───────────────────────────
  // In a Chrome content script `this` / `globalThis` / `window` are one and the
  // same object, so it makes no difference which a bundle attaches itself to.
  // In Firefox they are NOT: jszip.min.js picks `window`, jspdf.umd.min.js picks
  // the top-level `this` — the extension's sandbox — so `window.jspdf` stays
  // undefined and the PDF/ZIP download bailed out with "ספריות הקובץ לא נטענו".
  // Vendored globals must be resolved through the shim, which looks in both.
  t.section('vendor globals: resolved through the compat shim, not off window');
  {
    const fs = require('fs');
    const path = require('path');
    const { loadScripts, EXT_ROOT } = require('./helpers/env.js');
    const env = loadScripts('<!DOCTYPE html><html><body></body></html>', {
      url: 'https://www.court.gov.il/NGCS.Web.Site/HomePage.aspx',
      scripts: ['shared/browser-compat.js'],
    });
    const CD = env.window.CD;
    t.ok('the shim exposes a resolver', typeof CD.vendorGlobal === 'function');
    t.eq('unknown library → null', CD.vendorGlobal('NoSuchLib'), null);
    env.window.JSZip = { tag: 'zip' };
    t.eq('finds a library attached to window', CD.vendorGlobal('JSZip').tag, 'zip');

    // The regression guard: no content script may read a vendored library off
    // `window` alone again — that is precisely what broke the Firefox build.
    const dir = path.join(EXT_ROOT, 'content');
    const offenders = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .filter((f) => /=\s*w\.(JSZip|jspdf|jsPDF)\b/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    t.eq('no direct window.<lib> reads left', offenders.join(', '), '');
  }

  // Firefox does not run the default action for a click on an element that is
  // not in the document, so a download anchor must be appended before it is
  // clicked. Chrome does it either way, which is how a detached one slips in.
  t.section('downloads: the anchor is in the document before it is clicked');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const offenders = [];
    for (const dir of ['content', 'popup', 'options', 'about']) {
      const abs = path.join(EXT_ROOT, dir);
      if (!fs.existsSync(abs)) continue;
      for (const f of fs.readdirSync(abs)) {
        if (!f.endsWith('.js')) continue;
        const src = fs.readFileSync(path.join(abs, f), 'utf8');
        if (!/\.download\s*=/.test(src)) continue;              // no download anchor here
        if (!/appendChild\(a\)/.test(src)) offenders.push(dir + '/' + f);
      }
    }
    t.eq('every download anchor is attached first', offenders.join(', '), '');
  }

  // The resume record is keyed per CASE, but a run covers whatever the user
  // ticked. Finishing used to wipe the whole key, so downloading 3 decisions out
  // of 485 discarded the "already fetched" mark for the other 482 and the next
  // full run restarted from zero. Observed live: a wasted 33-minute
  // re-download. Finishing must forget only the ids the run was about.
  t.section('resume record: a partial run forgets only its own documents');
  {
    // Mirrors forgetDone() in list-panel.js.
    function forgetDone(store, key, doneSet, ids) {
      for (const id of ids) doneSet.delete(String(id));
      if (doneSet.size) store[key] = new Set(doneSet); else delete store[key];
    }
    const KEY = 'cd_progress_21212-08-21';

    // 483 downloaded by an earlier interrupted run.
    const all = new Set(Array.from({ length: 483 }, (_v, i) => 'doc' + i));
    const store = { [KEY]: new Set(all) };

    // The user now ticks 3 of them and that run succeeds.
    const done = new Set(all);
    forgetDone(store, KEY, done, ['doc0', 'doc1', 'doc2']);

    t.ok('the record survives', !!store[KEY]);
    t.eq('only the three are forgotten', store[KEY].size, 480);
    t.eq('a document outside the selection is still remembered', store[KEY].has('doc482'), true);
    t.eq('and the three can be fetched again', store[KEY].has('doc0'), false);

    // A run covering everything still resets, so a repeat click re-downloads.
    const done2 = new Set(store[KEY]);
    forgetDone(store, KEY, done2, Array.from(store[KEY]));
    t.eq('a whole-folder run clears the key', store[KEY], undefined);
  }

  t.section('resume record: finishing never wipes the whole case');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    // clearDone may only be reached THROUGH forgetDone, which decides based on
    // what is left — never called directly by a completion path.
    const calls = (code.match(/clearDone\(/g) || []).length;
    t.eq('clearDone is only defined and used inside forgetDone', calls, 2);
    t.ok('completion goes through forgetDone', /forgetDone\(pkey, done, runIds\)/.test(code));
    t.ok('the run records which ids it owns', /const runIds = chosen\.map/.test(code));
  }

  // THE bug behind "it went into cooldown and never came back". The cooldown
  // counted 120 separate one-second sleeps; a background tab gets intensive
  // timer throttling (~one wake per minute), so those 120 ticks took about two
  // HOURS. Measured live on a 485-document run: the counter moved 2 seconds in
  // 97, then 0 in 20 — with document.hidden === true. Long enough for the SSO
  // session to expire, which is how it surfaced as "פג תוקף הסשן".
  //
  // Re-implemented as an executable spec: the same deadline logic, driven by a
  // FAKE clock and a THROTTLED sleep, must still finish on wall-clock time.
  t.section('cooldown survives background-tab timer throttling');
  {
    let now = 0;
    const clock = () => now;
    // Every sleep is throttled to a full minute, however little was asked for.
    const throttledSleep = async () => { now += 60000; };

    async function waitUntilElapsed(seconds, onTick, abort) {
      const until = clock() + seconds * 1000;
      while (clock() < until) {
        if (abort && abort()) return;
        onTick(Math.max(1, Math.ceil((until - clock()) / 1000)));
        await throttledSleep();
      }
    }

    const ticks = [];
    await waitUntilElapsed(120, (left) => ticks.push(left), null);
    // 120s at one wake per minute = 2 sleeps. The old tick-counting loop needed
    // 120 of them — 120 minutes of real time.
    t.eq('a 120s cooldown takes 2 throttled wakes, not 120', ticks.length, 2);
    t.ok('and ends within one wake of the deadline', now <= 120000 + 60000);
    t.eq('the countdown shows real seconds left', ticks[0], 120);
    t.eq('and counts down by real time', ticks[1], 60);

    // Aborting (cancel / session lost) must still get out immediately.
    now = 0;
    const t2 = [];
    await waitUntilElapsed(120, (l) => t2.push(l), () => true);
    t.eq('abort returns before any wait', t2.length, 0);
  }

  // …and the shipped code must be the deadline version, not tick counting.
  t.section('cooldowns are wall-clock, not tick counted');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    t.eq('no "for (let s = cd" countdown left', /for \(let s = cd/.test(code), false);
    t.eq('both cooldowns use the deadline helper',
      (code.match(/await waitUntilElapsed\(/g) || []).length, 2);
    t.ok('the helper derives remaining time from a deadline', /until = Date\.now\(\)/.test(code));
  }

  // A 66-document run wedged, and while it was wedged NO session-bearing request
  // went out, so the SSO session idled away — the user got "פג תוקף הסשן" only
  // after a long freeze. Heavier cases string enough cooldowns together to reach
  // the same place without any freeze at all.
  t.section('keep-alive: renews the session and reports when it is gone');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    const ka = code.slice(code.indexOf('function keepAliveRequest'), code.indexOf('function stopKeepAlive'));

    // A static asset is served without entering the ASP.NET session pipeline, so
    // pinging one renews nothing while looking like it works.
    t.ok('does not ping a static asset', !/\.(css|js|png)['"]/.test(ka));
    t.ok('pings a real application endpoint', /NGCSViewerPage\.aspx\/GetAllImages/.test(ka));
    t.ok('derived from the page, not a hard-coded portal', /appRoot/.test(ka));
    // A malformed body gets the WAF block page instead of a harmless answer.
    t.ok('sends a well-formed document number', /documentNumber/.test(ka));

    // The ping is also the probe: a session that dies mid-cooldown must be seen
    // at once, not minutes later on the next document.
    // Matched as plain substrings: in the source these live inside a regex
    // literal, so the dots are backslash-escaped.
    t.ok('detects the SSO login interstitial',
      ka.indexOf('login') !== -1 && ka.indexOf('nidp') !== -1);
    t.ok('and a 401', /res\.status === 401/.test(ka));
    t.ok('records it for the run loops', /state\.sessionLost\s*=\s*true/.test(ka));
    t.ok('a failed ping alone does not abort', /catch \(e\)/.test(ka));

    // Both loops must act on it rather than sitting out the full cooldown —
    // the cooldowns via waitUntilElapsed's abort callback, the document loops
    // by checking directly.
    t.ok('both cooldowns abort on session loss',
      (code.match(/=>\s*state\.(cancel|wordCancel)\s*\|\|\s*state\.sessionLost/g) || []).length === 2);
    t.ok('the run loops check it too',
      (code.match(/if \(state\.sessionLost\)/g) || []).length >= 1);
    t.ok('the interval covers a cooldown', /KEEPALIVE_MS\s*=\s*90000/.test(code));
  }

  // A 66-document run downloaded 64, hit Net HaMishpat's burst limit, and never
  // came back — the panel stayed locked on "בטל" until the page was reloaded.
  // Two independent causes, both pinned here.
  t.section('download runs cannot wedge: timeouts + guaranteed release');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const lines = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l));
    const code = lines.join('\n');

    // 1. Every request to the portal must carry a deadline. `await fetch()` has
    //    no timeout of its own, and the burst limiter can accept a connection
    //    and never answer — stalling the loop with no error to catch.
    const bare = lines
      .map((l, i) => [i + 1, l])
      .filter(([, l]) => /(^|[^A-Za-z])fetch\s*\(/.test(l) && !/fetchT\s*\(/.test(l))
      // the wrapper itself is the one place a bare fetch is correct
      .filter(([, l]) => !/signal:\s*ctl\.signal/.test(l))
      .map(([n]) => n);
    t.eq('no un-timed fetch left in the download paths', bare.join(', '), '');
    t.ok('the wrapper aborts on a deadline', /AbortController/.test(code));

    // 2. The panel must be released no matter how the run ends. Without the
    //    finally, state.busy stayed true forever and nothing could be started.
    // Scoped to startDownload itself — a `finally` belonging to some later
    // function would otherwise satisfy a looser check and prove nothing.
    const from = code.indexOf('async function startDownload');
    const next = code.indexOf('\n  function wsleep', from);
    const run = code.slice(from, next > from ? next : undefined);
    t.ok('startDownload releases the panel in a finally',
      /finally\s*\{\s*finishRun\(\)/.test(run));
    t.ok('and finishRun is not left as the only happy-path call',
      (run.match(/finishRun\(\)/g) || []).length === 1);

    // 3. Image decoding is bounded as well — a data URL that never fires
    //    onload or onerror would freeze the run just as effectively.
    const img = code.slice(code.indexOf('function loadImg'));
    t.ok('loadImg has a timeout', /setTimeout/.test(img.slice(0, 500)));
  }

  // The same endpoint exists under each portal's own application root. Asking
  // the public host for a secured path is answered by the site's WAF with
  // "חסימת בקשה לא מורשית" — verified live — which the downloader read as the
  // court throttling it, so it waited out a cooldown having fetched nothing.
  t.section('portal root: derived from the page, not assumed to be secured');
  {
    const { loadScripts } = require('./helpers/env.js');
    const cases = [
      ['public decisions list', 'https://www.court.gov.il/NGCS.Web.Site/Decisions/DecisionList.aspx', '/NGCS.Web.Site'],
      ['securesso case page', 'https://securesso.court.gov.il/Ngcs.Web.Secured/Decision/DecisionList.aspx', '/Ngcs.Web.Secured'],
      ['secure (smart card)', 'https://secure.court.gov.il/NGCS.Web.Secured/CaseFile/PresentDocument.aspx', '/NGCS.Web.Secured'],
    ];
    for (const [label, url, expected] of cases) {
      const env = loadScripts('<!DOCTYPE html><html><body></body></html>', { url, scripts: ['shared/constants.js'] });
      t.eq(label, env.window.CD.appRoot(), expected);
    }
    const env = loadScripts('<!DOCTYPE html><html><body></body></html>', {
      url: 'https://www.court.gov.il/NGCS.Web.Site/HomePage.aspx', scripts: ['shared/constants.js'],
    });
    t.eq('resolves for another page too',
      env.window.CD.appRoot('https://securesso.court.gov.il/Ngcs.Web.Secured/PersonalAreaPage.aspx'), '/Ngcs.Web.Secured');

    // Regression guard: nothing may hard-code a secured path into a request.
    // The old version of this guard exempted PersonalAreaPage.aspx outright,
    // and that exemption is exactly what let header-sync.js keep sending
    // www.court.gov.il/Ngcs.Web.Secured/PersonalAreaPage.aspx — a path that host
    // answers with its WAF block page. A secured literal is now allowed ONLY on
    // a line that picks it by testing the hostname (or derives it via appRoot).
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const dir = path.join(EXT_ROOT, 'content');
    const offenders = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js')) continue;
      fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;                        // comments describe them freely
        if (!/['"]\/[Nn][Gg][Cc][Ss]\.[Ww]eb\.[Ss]ecured\//.test(line)) return;
        if (/location\.hostname|appRoot/.test(line)) return;            // chosen per portal — fine
        offenders.push(f + ':' + (i + 1));
      });
    }
    t.eq('no hard-coded secured request paths', offenders.join(', '), '');
  }

  // The per-document viewer flow (btnDocument → GetAllImages) is not served on
  // the public portal — verified A/B on one case: authenticated returned page
  // images for every row, public returned no DocumentNumber at all. The run has
  // to be able to say so, which means knowing which portal it is on.
  t.section('portal kind: public vs authenticated');
  {
    const { loadScripts } = require('./helpers/env.js');
    const cases = [
      ['public portal is public', 'https://www.court.gov.il/NGCS.Web.Site/Decisions/DecisionList.aspx', true],
      ['securesso is not public', 'https://securesso.court.gov.il/Ngcs.Web.Secured/Decisions/DecisionList.aspx', false],
      ['secure (smart card) is not public', 'https://secure.court.gov.il/NGCS.Web.Secured/CaseFile/PresentDocument.aspx', false],
    ];
    for (const [label, url, expected] of cases) {
      const env = loadScripts('<!DOCTYPE html><html><body></body></html>', { url, scripts: ['shared/constants.js'] });
      t.eq(label, env.window.CD.isPublicPortal(), expected);
    }
  }

  // `btnDownloadWordDocs2` is a hidden <a> that the decisions screen renders
  // into EVERY response — verified on an untouched page AND on a 200 that did
  // carry a DownloadDocuments URL. Treating its presence as "Net HaMishpat
  // blocked this document" painted every failure (session, network, server
  // error) as a court-side block, with no retry and nothing the user could act
  // on. Net HaMishpat genuinely offers only a minority of decisions as Word
  // (2 of 19 in the case this was diagnosed on), so that path must report
  // "not available as Word" — never "blocked".
  t.section('word: availability is not inferred from btnDownloadWordDocs2');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    t.eq('btnDownloadWordDocs2 is not tested in code', /btnDownloadWordDocs2/.test(code), false);
    t.eq('no "blocked by Net HaMishpat" wording left', /חסומים ע"י נט המשפט/.test(code), false);
    t.eq('reports unavailability instead', /אינם זמינים כ-Word/.test(code), true);
  }

  // The keep-alive's ORIGINAL sin: its selector required the literal
  // "court.gov.il" in the asset attribute, but both portals reference assets
  // root-relatively — so it matched nothing and fell through to location.href,
  // making the "light ping" a GET of the ASP.NET application page itself with a
  // junk query parameter, aimed at a bot-protected portal.
  //
  // Pinging a static asset instead fixed that but created a quieter problem —
  // static files skip the session pipeline, so the ping renewed nothing. What
  // must hold in BOTH designs is only this: never the application page, never a
  // fabricated cache-buster. The positive requirements now live in
  // 'keep-alive: renews the session and reports when it is gone'.
  t.section('keep-alive never pokes the application page');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    const fn = code.slice(code.indexOf('function keepAliveRequest'), code.indexOf('function startKeepAlive'));
    t.eq('no location.href fallback', /location\.href/.test(fn), false);
    t.eq('no _cdka cache-buster on the request', /_cdka/.test(code), false);
  }

  // Dead code: this never had a caller, and duplicated the Word path badly
  // enough to mislead anyone reading for the real one.
  t.section('no dead startDocDownload path');
  {
    const fs = require('fs');
    const path = require('path');
    const { EXT_ROOT } = require('./helpers/env.js');
    const src = fs.readFileSync(path.join(EXT_ROOT, 'content', 'list-panel.js'), 'utf8');
    t.eq('startDocDownload is gone', /startDocDownload/.test(src), false);
  }
}

module.exports = { run };

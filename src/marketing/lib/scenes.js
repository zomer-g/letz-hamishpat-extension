// Scene definitions: what each store screenshot shows and how to bring the
// real extension UI into that state. Every scene uses fixture markup from the
// jsdom suite (tests/fixtures/*) and fictional data (./data.js).
//
// scene = { name, file, headline, sub, pills, layout, shots: [{ key, viewport?, build }] }
// build({ fontsCss }) → { url, html, store, act(page), clip, clock, onPortalRequest }
//
// The frame (./frame.js) reads headline/sub/pills/layout; the generator runs
// the shots. A shot keyed 'popup' is drawn as the toolbar popup.

const fx = require('../../tests/fixtures/fixtures.js');
const hfx = require('../../tests/fixtures/hearings-fixtures.js');
const { page, bodyOf } = require('./portal.js');
const { EXT_ORIGIN } = require('./server.js');
const D = require('./data.js');

const SECURE = 'https://securesso.court.gov.il/Ngcs.Web.Secured';
const PUBLIC = 'https://www.court.gov.il/NGCS.Web.Site';
const POPUP_VIEWPORT = { width: 320, height: 760 };
// Side-layout scenes show the page behind the popup at 620/1160 scale.
const BACKDROP_VIEWPORT = { width: 1160, height: 1340 };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A blank one-page "scan" (white 2×3 PNG) for the viewer stand-in.
const PAGE_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEUlEQVR4nGP4//8/AxIGcQEA6RcO8l5wz9cAAAAASUVORK5CYII=';

// Local stand-in for the two portal calls of the PDF download path
// (list-panel.js postDocument → fetchAllImages). After `okDocs` documents the
// postback answers 401, which the extension treats as an expired session.
function portalRun({ okDocs }) {
  let posts = 0;
  return (route, req, u) => {
    if (/\/Viewer\/NGCSViewerPage\.aspx\/GetAllImages$/i.test(u.pathname)) {
      const body = JSON.parse(req.postData() || '{}');
      const isPing = !/^[0-9a-f]{32}$/i.test(String(body.documentNumber || ''));
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ d: isPing ? [] : ['data:image/png;base64,' + PAGE_PNG] }) });
    }
    if (req.method() === 'POST') {
      posts++;
      if (posts > okDocs) return route.fulfill({ status: 401, body: '' });
      const dn = ('0000000000000000000000000000000' + posts.toString(16)).slice(-32);
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<html><body><script>window.open("../Viewer/NGCSViewerPage.aspx?DocumentNumber=' + dn + '")</script></body></html>' });
    }
    return route.abort();
  };
}

function caseBanner() {
  // Same structure as tests/favorites.test.js: type+number in one leaf, then
  // ": parties", then the court — what the favorites/case-id readers parse.
  return '<div id="_ctl0_Header_CaseLocator"><span>' + D.CASE.type + ' ' + D.CASE.id + '</span>' +
    '<span>: ' + D.CASE.parties + '</span><span>' + D.CASE.court + '</span></div>';
}
function tabs(on, list) {
  return '<div class="mk-tabs">' + list.map((t) => '<span' + (t === on ? ' class="is-on"' : '') + '>' + t + '</span>').join('') + '</div>';
}
const CASE_TABS = ['פרטי תיק', 'החלטות', 'בקשות', 'כתבי טענות', 'פרוטוקולים', 'מועדי דיון', 'תיק נייר'];

function settings(extra) {
  return Object.assign({ enabled: true, ui: { showClownHat: true, floating: false } }, extra || {});
}

function decisionsBody(pager) {
  const grid = bodyOf(fx.decisionsPage({ rows: D.DECISIONS, caseBanner: null }));
  return caseBanner() + tabs('החלטות', CASE_TABS) +
    '<div class="mk-grid--docs">' + grid + '</div>' +
    '<div class="mk-pager">' + (pager || 'עמוד <b>1</b> מתוך 1 · ' + D.DECISIONS.length + ' החלטות') + '</div>';
}

function myHearingsBody() {
  const H = D.MY_HEARINGS;
  const col = (label, i) => ({ label, cells: H.map((h) => h[i]) });
  const html = hfx.lawyerRangeReportPage({
    columns: [col('תאריך דיון', 2), col('שעת דיון', 3), col('מספר תיק', 0), col('שם התיק', 1), col('סוג דיון', 4), col('בית משפט', 5), col('שופט', 6)],
  });
  // The fixture puts the from/to inputs in a bare form; give them labels.
  const body = bodyOf(html)
    .replace('<input type="text" id="_ctl0_FromDate"', '<span class="mk-caption">מתאריך </span><input type="text" id="_ctl0_FromDate" value="01/04/2026"')
    .replace('<input type="text" id="_ctl0_ToDate"', '<span class="mk-caption"> עד תאריך </span><input type="text" id="_ctl0_ToDate" value="31/05/2026"');
  return '<div class="mk-banner"><b style="font-size:15px;color:#1f3b57">הדיונים שלי</b><span class="mk-caption" style="margin:0">דו"ח דיונים לעורך/ת דין</span></div>' +
    '<div class="mk-report" style="display:flex;gap:6px;max-width:none">' + body.replace(/<div id="ReportGrid"[\s\S]*$/, '') + '</div>' +
    (body.match(/<div id="ReportGrid"[\s\S]*$/) || [''])[0];
}

// Reusable shot builders ───────────────────────────────────────────────────
function myHearingsShot(fontsCss, store) {
  return {
    url: SECURE + '/Reports/ReportLawyerSittingsQueryView.aspx',
    html: page({ title: 'הדיונים שלי - נט המשפט', body: myHearingsBody(), fontsCss, nav: ['אזור אישי', 'תיקים', 'הדיונים שלי', 'דוחות'] }),
    store: Object.assign({ cd_settings: settings() }, store || {}),
    act: async (p) => {
      await p.waitForSelector('.cd-panel[data-cd-hearings]');
      await p.click('.cd-panel[data-cd-hearings] [data-action="all"]');
    },
    onPortalRequest: 'abort',
  };
}

function popupShot(tab, store) {
  return {
    url: EXT_ORIGIN + '/popup/popup.html',
    html: null,
    store,
    clip: 'body',
    tabUrl: SECURE + '/Reports/ReportLawyerSittingsQueryView.aspx',
    act: async (p) => { if (tab) { await p.click(tab); await wait(150); } },
  };
}

const CAL_SETTINGS = {
  calendarId: 'demo@group.calendar.google.com', calendarName: 'דיונים — משרד לדוגמה',
  lastSyncAt: 0, lastSyncCount: 0, monthsAhead: 6,
  titleTemplate: '{caseId} {caseName}', locationTemplate: '{court}', descriptionTemplate: 'שופט: {judge}',
};

const SCENES = [
  // 1 ─ overview ────────────────────────────────────────────────────────────
  {
    name: 'hero',
    hero: true,
    sub: 'כלי העבודה שלך בנט המשפט — מסמכים, דיונים, יומנים ותיקים. הכול מקומי בדפדפן.',
    note: 'Chrome · Edge · Firefox',
    cards: [
      { icon: '📥', title: 'הורדת מסמכים באצווה', text: 'החלטות, בקשות, כתבי טענות, פרוטוקולים ותיק נייר — כ-PDF או כ-Word, ל-ZIP אחד עם אינדקס CSV.' },
      { icon: '☁️', title: 'ישר ל-Google Drive', text: 'במקום (או בנוסף ל-) ZIP: העלאה ל-Drive שלך, עם דילוג על קבצים שכבר הועלו.' },
      { icon: '📅', title: 'ייצוא דיונים', text: 'מועדי דיון ו"הדיונים שלי" ל-CSV ול-ICS, או סנכרון ל-Google Calendar שמעדכן ולא משכפל.' },
      { icon: '🧑‍⚖️', title: 'יומן שופט/ת', text: 'דוח הדיונים לשופט/ת על פני טווח תאריכים, כיומן יום / 4 ימים / שבוע / חודש.' },
      { icon: '🔎', title: 'איתור תיק מהיר', text: 'הדבקת מספר תיק בכל פורמט, או חיפוש לפי תיק מקור — פל"א, תעבורה, הוצל"פ ועוד.' },
      { icon: '⭐', title: 'תיקים מועדפים', text: 'כוכב על התיקים שחוזרים אליהם, וכניסה בלחיצה. נשמר מקומית בלבד.' },
      { icon: '🔁', title: 'ריצות ארוכות שלא מתחילות מאפס', text: 'נעצרה הורדה של מאות מסמכים? לוחצים שוב — והיא ממשיכה מהמסמך שנעצר.' },
      { icon: '🪟', title: 'מוטמע או חלון צף', text: 'הכלים בתוך עמודי האתר או בחלון צף אחד — בפורטל הציבורי ובפורטל המאובטח.' },
    ],
    foot: '<b>הכול רץ מקומית בדפדפן שלך</b> · בתוך הסשן המחובר · ללא שרת חיצוני · ללא איסוף נתונים',
    shots: [],
  },

  // 2 ─ documents ───────────────────────────────────────────────────────────
  {
    name: 'documents',
    headline: 'כל מסמכי התיק — בלחיצה אחת',
    sub: 'מסמנים החלטות, בקשות, כתבי טענות, פרוטוקולים או תיק נייר, והתוסף מוריד את כולם דרך הסשן שלך — ל-ZIP אחד עם index.csv, או ישר ל-Google Drive.',
    pills: ['PDF או Word', 'ZIP + index.csv', 'Google Drive'],
    shots: [{
      key: 'main',
      build: ({ fontsCss }) => ({
        url: SECURE + '/Decision/DecisionList.aspx',
        html: page({ title: 'תיקית החלטות - נט המשפט', body: decisionsBody(), fontsCss }),
        store: { cd_settings: settings({ destinations: { localZip: true, server: false, drive: true } }) },
        onPortalRequest: 'abort',
        act: async (p) => {
          await p.waitForSelector('.cd-panel');
          await p.click('.cd-panel [data-action="all"]');
          await p.evaluate(() => { const el = document.querySelector('.mk-tabs'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 52); });
        },
      }),
    }],
  },

  // 3 ─ hearings export ─────────────────────────────────────────────────────
  {
    name: 'hearings',
    headline: 'הדיונים שלך — ל-CSV, ל-ICS או ליומן Google',
    sub: 'ב"הדיונים שלי" או במועדי הדיון של תיק: מסמנים, ומקבלים CSV שנפתח נכון באקסל וקובץ ICS לכל יומן — או סנכרון ישיר ל-Google Calendar.',
    pills: ['CSV + ICS', 'סנכרון ל-Google Calendar', 'טווח תאריכים'],
    shots: [{ key: 'main', build: ({ fontsCss }) => myHearingsShot(fontsCss) }],
  },

  // 4 ─ Google Calendar sync (popup tab) ────────────────────────────────────
  {
    name: 'calendar',
    headline: 'סנכרון ליומן Google — בלי כפילויות',
    sub: 'בוחרים יומן ומבנה אירוע. סנכרון חוזר מעדכן את האירוע הקיים כשדיון נדחה — ולא יוצר אירוע נוסף. דיון שבוטל מסומן ולא נמחק.',
    pills: ['דיון שנדחה מתעדכן', 'מבנה אירוע לבחירתך'],
    steps: [
      'מתחברים לחשבון Google ובוחרים יומן — או יוצרים יומן חדש.',
      'קובעים כמה חודשים קדימה, ואיך ייראו הכותרת, המיקום והתיאור של כל אירוע.',
      'בעמוד הדיונים לוחצים "🔄 ל-Google": אירוע לכל דיון. סנכרון חוזר מעדכן — לא משכפל.',
    ],
    layout: { side: true },
    shots: [
      { key: 'backdrop', viewport: BACKDROP_VIEWPORT, build: ({ fontsCss }) => myHearingsShot(fontsCss) },
      { key: 'popup', viewport: POPUP_VIEWPORT, build: () => popupShot('#tab-calendar', { cd_settings: settings({ calendarSync: CAL_SETTINGS }) }) },
    ],
  },

  // 5 ─ judge calendar ──────────────────────────────────────────────────────
  {
    name: 'judge',
    headline: 'יומן השופט/ת — שבוע שלם במבט אחד',
    sub: 'בוחרים בית משפט, שופט/ת וטווח תאריכים — התוסף אוסף את דוח הדיונים יום אחר יום ומציג אותו כיומן. עובד גם בפורטל הציבורי, בלי הזדהות.',
    pills: ['יום · 4 ימים · שבוע · חודש', 'הורדה ל-CSV / ICS', 'פורטל ציבורי ומאובטח'],
    shots: [{
      key: 'main',
      build: ({ fontsCss }) => {
        const court = { value: 'C1', text: 'בית משפט השלום בתל אביב - יפו' };
        const judge = { value: 'J1', text: 'השופטת רות דוגמה' };
        const body = '<div class="mk-banner"><b style="font-size:15px;color:#1f3b57">דיונים לשופט ליום דיונים</b></div>' +
          '<div class="mk-report">' + bodyOf(hfx.judgeReportPage({ court, judge })).replace(/<div id="SittingGrid"[\s\S]*$/, '') + '</div>' +
          // The fixture's always-hidden #SittingGrid stands in for the real
          // page's grid host; here it is visible (and empty) so the panel the
          // extension anchors into it is on screen, as it is on the live page.
          '<div id="SittingGrid"><div class="ag-root-wrapper" style="border:0;background:none"></div></div>';
        return {
          url: PUBLIC + '/Calendar/CalendarSittingJudge.aspx',
          html: page({ title: 'דיונים לשופט - נט המשפט', body, fontsCss, locator: false, user: 'כניסה ללא הזדהות', nav: ['דף הבית', 'חיפוש תיקים', 'יומן דיונים'] }),
          store: { cd_settings: settings({ judgeCalendar: { view: 'week', fields: { time: true, sittingType: true, caseType: true, caseId: true, caseName: true } } }) },
          clock: '2026-04-07T09:00:00+03:00',
          onPortalRequest: 'abort',
          // The calendar window is the real content/judge-calendar.js, fed the
          // fictional week directly: the day-by-day collection that normally
          // fills it needs live portal postbacks, which this generator never makes.
          act: async (p, data) => {
            await p.waitForSelector('.cd-panel[data-cd-hearings]');
            await p.evaluate((hearings) => window.CD.openJudgeCalendar(hearings,
              { judgeName: 'השופטת רות דוגמה', courtName: 'בית משפט השלום בתל אביב - יפו', from: '05/04/2026', to: '30/04/2026' },
              { judgeCalendar: { view: 'week', fields: { time: true, sittingType: true, caseType: true, caseId: true, caseName: true } } }), D.judgeWeek());
          },
          settle: 600,
        };
      },
    }],
  },

  // 6 ─ quick locate + favorites ────────────────────────────────────────────
  {
    name: 'locate',
    headline: 'איתור תיק מהיר ותיקים מועדפים',
    sub: 'מדביקים מספר תיק בכל פורמט — 12345-01-26, 12345/01/2026 או ת"א 12345-01-26 — ונכנסים. התיקים שחוזרים אליהם נשמרים בכוכב, מקומית בלבד.',
    pills: ['כל פורמט של מספר תיק', 'חיפוש לפי תיק מקור', 'מועדפים בלחיצה'],
    shots: [{
      key: 'main',
      build: ({ fontsCss }) => ({
        url: SECURE + '/CaseDetails.aspx',
        html: page({
          title: 'פרטי תיק - נט המשפט', fontsCss,
          body: caseBanner() + tabs('פרטי תיק', CASE_TABS) +
            '<div class="mk-report" style="max-width:none;border-radius:0 4px 4px 4px">' +
              '<b>סוג הליך</b><span>תביעה אזרחית</span><b>תאריך פתיחה</b><span>07/01/2026</span>' +
              '<b>שופט/ת</b><span>השופטת רות דוגמה</span><b>סטטוס</b><span>פתוח</span>' +
              '<b>מותב</b><span>' + D.CASE.court + '</span></div>',
        }),
        store: { cd_settings: settings(), cd_favorites: D.FAVORITES, cd_fav_open: true },
        onPortalRequest: 'abort',
        act: async (p) => {
          await p.waitForSelector('#cd-fav-panel .cd-fav-open');
          await p.fill('#cd-caseopen-panel .cd-co__input', 'ע"א 54321/02/2026');
        },
      }),
    }],
  },

  // 7 ─ source-case lookup (popup tab) ──────────────────────────────────────
  {
    name: 'source-cases',
    headline: 'מתיקי מקור לתיקי בית משפט',
    sub: 'מדביקים רשימה של מספרי פל"א, דו"חות תעבורה, תיקי הוצל"פ או הודעות קנס — ומקבלים טבלה של תיקי בית המשפט שנמצאו לכל אחד, להעתקה לאקסל או ל-CSV.',
    pills: ['רשימה שלמה בהרצה אחת', 'העתקה לאקסל / CSV'],
    steps: [
      'בוחרים סוג תיק מקור — פל"א, דו"ח תעבורה, תיק הוצל"פ, הודעת קנס ועוד.',
      'מדביקים את המספרים, אחד בכל שורה, ולוחצים "הרץ".',
      'התוסף עובר על מסך החיפוש של נט המשפט בלשונית הפתוחה; בינתיים אפשר לסגור את החלונית.',
      'מתקבלת טבלה: תיק בית המשפט, בית המשפט והסטטוס לכל מספר מקור.',
    ],
    layout: { side: true },
    shots: [
      {
        key: 'backdrop',
        viewport: BACKDROP_VIEWPORT,
        build: ({ fontsCss }) => ({
          url: SECURE + '/SearchCase/CasesSearchExternalView.aspx',
          html: page({
            title: 'תיקים לפי מס\' תיק מקור - נט המשפט', fontsCss,
            body: '<div class="mk-banner"><b style="font-size:15px;color:#1f3b57">תיקים לפי מס\' תיק מקור</b></div>' +
              '<div class="mk-report"><span>סוג תיק מקור</span><select><option>תיק משטרתי (פל"א)</option></select>' +
              '<span>מספר תיק מקור</span><input type="text" value="44444/2025"><span></span><span><input type="button" value="אישור"></span></div>' +
              '<div class="ag-root-wrapper"><div class="ag-header"><div class="ag-header-cell">מספר תיק</div><div class="ag-header-cell">סוג</div><div class="ag-header-cell">בית משפט</div><div class="ag-header-cell">מצב תיק</div></div>' +
              '<div class="ag-center-cols-container"><div role="row"><div role="gridcell">22222-09-25</div><div role="gridcell">עפ"ג</div><div role="gridcell">בית המשפט המחוזי מרכז-לוד</div><div role="gridcell">פעיל</div></div></div></div>',
          }),
          store: { cd_settings: settings() },
          onPortalRequest: 'abort',
        }),
      },
      { key: 'popup', viewport: POPUP_VIEWPORT, build: () => popupShot('#tab-bulk', { cd_settings: settings(), cd_bulk_job: D.BULK_JOB }) },
    ],
  },

  // 8 ─ floating window + an interrupted long run (public portal) ──────────
  {
    name: 'floating',
    headline: 'חלון צף, וריצות ארוכות שממשיכות מהנקודה',
    sub: 'אפשר לאסוף את כל הכלים לחלון צף אחד מעל העמוד. ותיק של מאות מסמכים? אם החיבור נותק באמצע, מה שירד נשמר — ולחיצה נוספת ממשיכה מהמסמך שבו נעצרה ההורדה.',
    pills: ['מוטמע או צף — לבחירתך', 'המשך מהנקודה', 'שומר על החיבור בריצות ארוכות'],
    shots: [{
      key: 'main',
      build: ({ fontsCss }) => ({
        url: PUBLIC + '/Decision/DecisionList.aspx',
        html: page({ title: 'תיקית החלטות - נט המשפט', body: decisionsBody(), fontsCss, locator: false, user: ' ', nav: ['דף הבית', 'חיפוש תיקים', 'יומן דיונים'] }),
        store: { cd_settings: settings({ ui: { showClownHat: true, floating: true } }) },
        // A real run of the extension's PDF path against a local stand-in for
        // the portal: the document postback answers with a DocumentNumber and
        // the viewer WebMethod with a one-page image, until the 5th document,
        // where the postback answers 401 — the same signal a dropped session
        // gives. The panel then shows its own "session expired, will resume"
        // message. (The keep-alive ping hits the same WebMethod and gets [].)
        onPortalRequest: portalRun({ okDocs: 4 }),
        act: async (p) => {
          await p.waitForSelector('#cd-float .cd-panel');
          await p.click('#cd-float .cd-panel [data-action="all"]');
          await p.click('#cd-float .cd-panel [data-action="download"]');
          await p.waitForFunction(() => /פג תוקף ההזדהות/.test((document.querySelector('#cd-float [data-cd="status"]') || {}).textContent || ''), null, { timeout: 60000 });
        },
        settle: 300,
      }),
    }],
  },
];

module.exports = { SCENES };

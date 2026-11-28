# לץ המשפט — תוסף דפדפן לנט המשפט ⚖️🃏

**לץ המשפט** מוסיף כלי עבודה מהירים למערכת **נט המשפט** של בתי המשפט בישראל:
הורדת מסמכים בבת אחת, ייצוא דיונים ליומן, יומן שופט/ת, איתור תיק מהיר (גם לפי
תיק מקור) ותיקים מועדפים. הכול רץ מקומית בדפדפן, בתוך הסשן המחובר של המשתמש,
בפורטל המאובטח ובפורטל הציבורי.

**Chrome ו-Firefox נבנים מאותו קוד בדיוק, באותה גרסה** — עץ מקור אחד, שני יעדי בנייה.

> 🌐 [עמוד התוסף](https://www.z-g.co.il/court-downloader) · 🔒 [מדיניות פרטיות](https://www.z-g.co.il/court-downloader/privacy) · 📋 [היסטוריית גרסאות](CHANGELOG.md)

![לץ המשפט](docs/screenshots/hero.png)

| | |
|---|---|
| ![הורדת מסמכים](docs/screenshots/documents.png) | ![ייצוא דיונים](docs/screenshots/hearings.png) |
| ![סנכרון ליומן Google](docs/screenshots/calendar.png) | ![יומן שופט](docs/screenshots/judge.png) |
| ![איתור תיק ומועדפים](docs/screenshots/locate.png) | ![מתיקי מקור לתיקי בית משפט](docs/screenshots/source-cases.png) |
| ![חלון צף והמשך מהנקודה](docs/screenshots/floating.png) | |

צילומי המסך נוצרים מהתוסף עצמו, עם נתונים בדויים, ב-`src/marketing/generate.js`
(ראו [src/marketing/README.md](src/marketing/README.md)).

## מה התוסף עושה

- **📥 הורדת מסמכים באצווה**: סימון מסמכים מכל תיקיות התיק (החלטות, בקשות, כתבי טענות, פרוטוקולים, מוצגים, תיק נייר…) והורדה כ-ZIP אחד עם אינדקס CSV. ה-PDF נבנה בדפדפן (jsPDF) מתוך ה-viewer של האתר. בהחלטות, בפסקי דין ובפרוטוקולים אפשר לבחור גם ב-Word של נט המשפט עצמה. יש מצב "סניגוריה" לפרוטוקולים (עמוד ראשון ואחרון).
- **🔁 ריצות ארוכות**: שמירה על החיבור לאורך הריצה. אם ההזדהות פגה באמצע, מה שירד נשמר, ולחיצה חוזרת ממשיכה מהמסמך שבו ההורדה נעצרה.
- **📅 דיונים ויומן Google**: ייצוא רשימות דיונים (מועדי דיון בתיק, "הדיונים שלי" בטווח תאריכים) כ-CSV + ICS, או סנכרון ל-Google Calendar. סנכרון חוזר מעדכן אירוע קיים ולא משכפל.
- **🧑‍⚖️ יומן שופט/ת**: איסוף אוטומטי של דוח "דיונים לשופט ליום דיונים" על פני טווח תאריכים והצגתו כיומן אינטראקטיבי (יום / 4 ימים / שבוע / חודש). עובד גם בפורטל הציבורי וגם במאובטח.
- **🔎 איתור תיק מהיר**: הדבקת מספר תיק בכל פורמט (`12345-01-26`, `12345/01/2026`, `ת"א 12345-01-26`) ופתיחה בלחיצה אחת. חיפוש גם לפי תיק מקור (פל"א, תעבורה, הוצל"פ, הודעת קנס…), ובחלונית התוסף לרשימה שלמה של תיקי מקור, עם ייצוא ל-CSV.
- **⭐ תיקים מועדפים**: סימון תיקים בכוכב וכניסה מהירה אליהם. נשמר מקומית בלבד.
- **☁️ Google Drive (אופציונלי)**: לצד ה-ZIP המקומי, או במקומו, העלאה ל-Drive של המשתמש, עם דילוג על קבצים קיימים. פועל רק אם המשתמש התחבר בעצמו.

שתי תצורות תצוגה לכל פיצ'ר: **מוטמע** בתוך עמודי האתר, או **חלונית צפה**.

## פרטיות ואבטחה

- אין שרת של התוסף. שום נתון לא נשלח לשום מקום כברירת מחדל — הכול נשאר בדפדפן.
- התוסף רץ בתוך הסשן הקיים של המשתמש ולא נוגע בסיסמאות/עוגיות; הוא לא מבצע הזדהות בשם המשתמש.
- יעדי Drive/Calendar משתמשים ב-OAuth של Google בהיקפים מינימליים (`drive.file`, `calendar`), ורק אחרי שהמשתמש התחבר בעצמו.
- אין קוד מרוחק: כל הספריות (jsPDF, JSZip) ארוזות בתוסף.

פירוט: [PRIVACY_POLICY.md](PRIVACY_POLICY.md) · [SECURITY.md](SECURITY.md) · [תרשים זרימת נתונים](docs/chrome-web-store/REVIEWER_NOTES.md).

## מבנה הריפו

```
src/           עץ המקור היחיד — שני הדפדפנים נבנים ממנו
docs/
├── screenshots/       צילומי מסך ממותגים (1280×800, משמשים לשתי החנויות; נוצרים ב-src/marketing/)
├── chrome-web-store/  טקסטי רישום + הערות לבוחן של CWS
├── firefox-amo/       מדריך העלאה ל-AMO והגדרת OAuth לפיירפוקס
├── testing/           צ'קליסט רגרסיה + תוכניות בדיקה
└── site/              נוסחי עמודי האתר (בית / פרטיות / תנאים)
```

## בנייה ובדיקות

```bash
cd src
npm ci                 # jsdom — תלות הפיתוח היחידה
npm test               # סוויטת jsdom, ללא רשת
npm run build:all      # בונה את שתי החבילות: כרום + פיירפוקס
```

| פקודה | פלט |
|---|---|
| `npm run build` | `dist/extension-v<version>.zip` — ל-Chrome Web Store |
| `npm run build:firefox` | `dist/firefox-extension-v<version>.zip` — ל-AMO, וגם `dist/firefox/` לא ארוז |
| `npm run build:all` | שתיהן, מאותה גרסה |

**איך זה עובד:** קובץ אחד בלבד נבדל בין הדפדפנים — המניפסט. `build-zip.js` ממיר
אותו ליעד פיירפוקס (background מ-service worker ל-event page, הוספת
`browser_specific_settings.gecko` עם המזהה הקבוע והצהרת "לא אוסף מידע", והסרת
מפתח `oauth2` שקיים רק בכרום). כל שאר הקבצים זהים בייט-בבייט. חוזה זה מקובע
בבדיקות (`tests/dual-build.test.js`) כדי שלא יישבר בשקט.

בקוד יש שני מנגנוני התאמה בלבד: שים תאימות `chrome`↔`browser`
(`shared/browser-compat.js`, נטען ראשון בכל הקשר), וזיהוי יכולת ב-service worker
שבוחר בין `identity.getAuthToken` (כרום) ל-`identity.launchWebAuthFlow` (פיירפוקס).

## התקנה לפיתוח

- **Chrome/Edge:** `chrome://extensions` → מצב מפתח → "טעינת תוספת לא ארוזה" → בחירת `src/`.
- **Firefox:** `npm run build:firefox`, ואז `about:debugging` → "Load Temporary Add-on" →
  בחירת `src/dist/firefox/manifest.json` (המניפסט המותמר קיים רק בתוצר הבנייה).

> ⚠️ אין להשאיר את גרסת החנות מותקנת לצד העותק המקומי — שני עותקים חולקים מצב עמוד
> ומשבשים זה את זה. פירוט: [docs/testing/TESTING.md](docs/testing/TESTING.md).

**בדיקות רגרסיה:** כל גרסה נבדקת ביחידות (jsdom) וגם חי — על שני הדומיינים
(הציבורי + המאובטח), בשתי תצורות התצוגה, **ובשני הדפדפנים**.

## English (in brief)

**Letz HaMishpat** ("The Court Jester") is an MV3 browser extension that adds power
tools to Israel's *Net HaMishpat* court portal: bulk document download (ZIP + CSV
index, PDFs built client-side, or the site's own Word files; resumable after a
dropped session), hearing-list export (CSV/ICS/Google Calendar), an interactive
judge-docket calendar, instant case locate (also by source-case number, singly or
as a list), and local favorites, on both the public and the authenticated portal.
Everything runs client-side inside the user's own session; the optional Google
Drive/Calendar destinations are user-configured. No remote code, no extension
server, no data collection.

**Chrome and Firefox ship from one source tree at the same version.** Only the
manifest differs, generated at build time (`npm run build:all`); a
`chrome`→`browser` shim and a capability check around the OAuth call are the only
code-level adaptations. `cd src && npm ci && npm test` runs the offline jsdom
suite. See [CHANGELOG.md](CHANGELOG.md) for the full version history.

## רישיון

[MIT](LICENSE) © Guy Zomer. קוד הסקרייפר/השרת הנלווה אינו חלק מריפו זה.

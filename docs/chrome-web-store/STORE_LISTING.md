# Chrome Web Store Listing — לץ המשפט

_Reflects extension version 0.19.8. Every claim was checked against `src/` and
`CHANGELOG.md`. The personal API-server destination is hidden in the UI and is
deliberately not advertised._

The paste-ready, field-by-field version (with the screenshot slots) is
section 2 of [`CWS_DASHBOARD_TEXTS.md`](CWS_DASHBOARD_TEXTS.md).

## עברית (he, primary)

### Name (≤75)
לץ המשפט — הורדת מסמכים, דיונים ויומנים מנט המשפט

> In the store, the name comes from the manifest (`__MSG_extension_name__` =
> "לץ המשפט"). The line above is the full title for places that show one.

### Summary (≤132)
הורדת מסמכי תיק מנט המשפט ל-ZIP או ל-Drive, דיונים ל-CSV/ICS וליומן Google, יומן שופט/ת, איתור תיק ומועדפים. הכול מקומי בדפדפן.

_(127 characters.)_

### Detailed description
לץ המשפט מוסיף לנט המשפט את מה שחסר בעבודה היומיומית: הורדה של מסמכי התיק בלחיצה אחת, ייצוא דיונים ליומן, יומן שופט/ת, איתור תיק מהיר ותיקים מועדפים. הכול רץ מקומית בדפדפן שלכם, בתוך הסשן שכבר פתחתם בנט המשפט. אין שרת ביניים, והתוסף לא נוגע בתהליך ההזדהות. עובד בפורטל המאובטח (עם הזדהות) ובפורטל הציבורי (www.court.gov.il).

📥 הורדת מסמכים באצווה
• בכל רשימת מסמכים (החלטות, בקשות, כתבי טענות, תצהירים, פסקי דין, פרוטוקולים, מוצגים ותיק נייר) מופיעה תיבת סימון ליד כל שורה. אפשר "סמן הכל", בחירה ידנית, או Shift לבחירת טווח.
• לוחצים "הורדה", והתוסף מוריד את כל הנבחרים דרך הסשן שלכם ואורז אותם ל-ZIP אחד עם index.csv שמפרט כל מסמך. תיקים גדולים מתפצלים אוטומטית לכמה קובצי ZIP.
• PDF או Word: כל מסמך נבנה כ-PDF בתוך הדפדפן. בהחלטות, בפסקי דין ובפרוטוקולים אפשר לבחור במקום זה את הורדת ה-Word של נט המשפט, למסמכים שהאתר מציע כ-Word.
• שמות הקבצים לפי סוג, תאריך ומספר תיק, או לפי שם המסמך בנט המשפט. מסמכי "אישור הגשה" מדולגים כברירת מחדל.
• מצב "סניגוריה" במסך הפרוטוקולים: מכל פרוטוקול נשמרים רק העמוד הראשון והאחרון.
• במקום ZIP, או בנוסף לו, אפשר להעלות את הקבצים ל-Google Drive שלכם, עם דילוג על קבצים שכבר הועלו.

🔁 ריצות ארוכות שלא מתחילות מאפס
• תיק של מאות מסמכים? התוסף שומר על החיבור לאורך הריצה. אם ההזדהות פגה באמצע, כל מה שכבר ירד נשמר. אחרי התחברות מחדש, לחיצה נוספת על "הורדה" ממשיכה מהמסמך שבו ההורדה נעצרה.
• אפשר לבטל ריצה בכל רגע.

📅 דיונים ויומן Google
• במועדי הדיון של תיק, ב"הדיונים שלי" (עם טווח תאריכים) ובדוח הדיונים לשופט/ת: מסמנים דיונים ומורידים קובץ CSV, שנפתח נכון באקסל בעברית, וקובץ ICS לייבוא לכל יומן.
• סנכרון ל-Google Calendar, ליומן שתבחרו: אירוע לכל דיון, עם כותרת, מיקום ותיאור לפי תבנית שלכם. כשדיון נדחה, סנכרון חוזר מעדכן את האירוע הקיים ולא יוצר כפילות. דיון שנעלם מנט המשפט מסומן "בוטל" ולא נמחק.
• בפורטל המאובטח, באזור האישי ובדוח "הדיונים שלי", יש בראש העמוד כפתור "סנכרון יומן ל-Google" שמסנכרן את הדיונים שלך בלחיצה אחת.

🧑‍⚖️ יומן שופט/ת
• בוחרים בית משפט, שופט/ת וטווח תאריכים. התוסף אוסף את דוח "דיונים לשופט ליום דיונים" יום אחר יום ומציג אותו כיומן אינטראקטיבי: יום, 4 ימים, שבוע או חודש, עם בחירה אילו פרטים להציג. אפשר גם להוריד את הדיונים כ-CSV ו-ICS.
• עובד גם בפורטל הציבורי, בלי הזדהות.

🔎 איתור תיק מהיר ותיקי מקור
• מדביקים מספר תיק בכל פורמט (12345-01-26, 12345/01/2026, ת"א 12345-01-26) ונכנסים לתיק.
• חיפוש לפי תיק מקור: דו"ח תעבורה, תיק משטרתי (פל"א), תיק הוצל"פ, הודעת קנס ועוד.
• בחלונית התוסף: מדביקים רשימה של מספרי תיק מקור ומקבלים טבלה עם תיקי בית המשפט שנמצאו לכל אחד, להעתקה לאקסל או לייצוא CSV.

⭐ תיקים מועדפים
• מסמנים בכוכב את התיקים שחוזרים אליהם, ונכנסים אליהם בלחיצה. הרשימה נשמרת מקומית, בדפדפן בלבד.

🪟 מוטמע או חלון צף
• הכלים מופיעים בתוך עמודי נט המשפט. אם תרצו, אפשר לרכז אותם בחלון צף אחד שאפשר לגרור, למזער ולהסתיר. המתג "לץ המשפט פועל" בראש העמוד מכבה את כל הכלים בלחיצה.

🔒 פרטיות
• כל ההורדה מתבצעת בדפדפן שלכם, מול שרתי נט המשפט. לתוסף אין שרת, ושום נתון על התיקים או על ההורדות שלכם לא נשלח אלינו.
• אין לתוסף גישה לסיסמאות, ל-cookies או לפרטי הזדהות. אין מעקב, אנליטיקה או טלמטריה.
• Google Drive ו-Google Calendar פועלים רק אם תתחברו אליהם במפורש, ורק מול החשבון שלכם.

עמוד הבית: https://www.z-g.co.il/court-downloader
מדיניות פרטיות: https://www.z-g.co.il/court-downloader/privacy
תנאי שימוש: https://www.z-g.co.il/court-downloader/terms
קוד פתוח (MIT): https://github.com/zomer-g/letz-hamishpat-extension
פותח עצמאית על ידי עו"ד גיא זומר · guy@z-g.co.il
כלי עצמאי ולא רשמי. אינו קשור לרשות השופטת או לגוף ממשלתי כלשהו.

---

## English (en, secondary)

### Name (≤75)
לץ המשפט — Documents, Hearings & Calendars for Israel's Net HaMishpat

### Summary (≤132)
Download Net HaMishpat case files to ZIP or Drive, hearings to CSV/ICS/Google Calendar, judge calendar, quick locate. In-browser.

_(129 characters.)_

### Detailed description
לץ המשפט ("the Court Jester") adds the everyday tools that Israel's Net HaMishpat court portal is missing: one-click download of a case's documents, hearing export to your calendar, a judge's-docket calendar, quick case locate and favorites. Everything runs locally in your browser, inside the session you already opened on Net HaMishpat. There is no relay server, and the extension never touches the login flow. It works on the authenticated portal and on the public one (www.court.gov.il).

📥 Bulk document download
• Every document list (decisions, motions, pleadings, affidavits, judgments, protocols, exhibits and the paper file) gets a checkbox per row. Use "select all", pick rows by hand, or Shift-click a range.
• Click "download". The extension fetches every selected item over your own session and packs them into one ZIP with an index.csv describing each document. Large cases split into several ZIPs automatically.
• PDF or Word: each document is built as a PDF in the browser. On decisions, judgments and protocols you can switch to Net HaMishpat's own Word download instead, for the documents the site offers as Word.
• Files are named by type, date and case number, or by the document's title on Net HaMishpat. "Submission confirmation" documents are skipped by default.
• "Defense" mode on the protocols screen keeps only the first and last page of each protocol.
• Instead of a ZIP, or alongside it, you can upload the files to your own Google Drive. Files already uploaded are skipped.

🔁 Long runs that don't start over
• A case with hundreds of documents? The extension keeps the session alive during the run. If your login expires mid-run, everything already downloaded is kept. Sign in again, click "download", and it resumes from the document where it stopped.
• You can cancel at any time.

📅 Hearings and Google Calendar
• On a case's hearing dates, on "My Hearings" (with a date range) and on the judge's docket report: select hearings and get a CSV that opens correctly in Hebrew Excel, plus an ICS file for any calendar.
• Google Calendar sync to a calendar you choose: one event per hearing, with the title, location and description built from your own templates. When a hearing is rescheduled, re-syncing updates its existing event instead of adding a duplicate. A hearing that disappears from Net HaMishpat is marked "cancelled" rather than deleted.
• On the authenticated portal's personal area and "My Hearings" report, a "Sync calendar to Google" button at the top of the page syncs your hearings in one click.

🧑‍⚖️ Judge calendar
• Pick a court, a judge and a date range. The extension collects the "hearings per judge per day" report day by day and shows it as an interactive calendar: day, 4 days, week or month, with a choice of which details to show. You can also download the hearings as CSV and ICS.
• Works on the public portal too, without logging in.

🔎 Quick locate and source cases
• Paste a case number in any format (12345-01-26, 12345/01/2026, ת"א 12345-01-26) and open the case.
• Search by source case: traffic report, police file (פל"א), enforcement file (הוצל"פ), fine notice and more.
• In the extension popup, paste a whole list of source-case numbers and get a table of the court cases found for each one, ready to copy into Excel or export as CSV.

⭐ Favorite cases
• Star the cases you keep coming back to and open them in one click. The list is stored locally, in your browser only.

🪟 In-page or floating window
• The tools sit inside Net HaMishpat's own pages. If you prefer, you can gather them into one floating window that you can drag, minimize and hide. The "לץ המשפט on" switch at the top of the page turns everything off in one click.

🔒 Privacy
• All downloading runs in your own browser, against Net HaMishpat's servers. The extension has no server, and nothing about your cases or downloads is sent to us.
• No access to passwords, cookies or credentials. No tracking, analytics or telemetry.
• Google Drive and Google Calendar run only if you explicitly connect them, and only against your own account.

Homepage: https://www.z-g.co.il/court-downloader
Privacy policy: https://www.z-g.co.il/court-downloader/privacy
Terms of use: https://www.z-g.co.il/court-downloader/terms
Open source (MIT): https://github.com/zomer-g/letz-hamishpat-extension
Independently developed by Adv. Guy Zomer · guy@z-g.co.il
An independent, unofficial tool. Not affiliated with the Israeli judiciary or any government body.

### Category
Productivity

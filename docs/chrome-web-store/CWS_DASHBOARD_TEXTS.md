# CWS Developer Dashboard — Copy-Paste Texts

> Paste these as-is into the Chrome Web Store Developer Dashboard. Order follows
> the dashboard sections. Reflects extension version 0.19.8 (name: "לץ המשפט").
> **Nothing here has been applied to the dashboard.** The CWS API cannot edit
> listing text or screenshots, so a person has to paste them in.

---

## 0. Store listing URLs

| Field | URL |
|---|---|
| Homepage URL | `https://www.z-g.co.il/court-downloader` |
| Privacy policy URL | `https://www.z-g.co.il/court-downloader/privacy` |
| Terms of service URL | `https://www.z-g.co.il/court-downloader/terms` |
| Support URL | `https://github.com/zomer-g/letz-hamishpat-extension/issues` |

---

## 1. Privacy practices

### Privacy Policy URL
```
https://www.z-g.co.il/court-downloader/privacy
```
(Must resolve over HTTPS without login. Verified by reviewer.)

### Single Purpose Description
Current text (still accurate for what it covers):
```
The extension lets a user who is signed into Net HaMishpat (the Israeli courts portal, נט המשפט) download and save their own case materials that they select — case documents (saved as PDFs in a single ZIP file with a CSV index) and hearing schedules — to their own computer and/or to their own Google Drive, and optionally sync their own hearings to a Google Calendar they choose. One coherent purpose: downloading and saving the user's own case documents and hearings.
```

**Proposed update (optional; your call).** The current text doesn't mention
the judge calendar, quick case locate, source-case lookup or favorites, which
have shipped since it was written. Changing the single-purpose text can
trigger a fresh review, so it's listed here and not applied:
```
A work tool for Net HaMishpat (the Israeli courts portal, נט המשפט), active only on court.gov.il pages. It helps the user save and organize case information from the portal: download the case documents they select (PDF or Word, in a ZIP with a CSV index, or to their own Google Drive), export hearing schedules (CSV/ICS, or sync to a Google Calendar they choose, including a judge's hearing list shown as a calendar), and get to cases faster (quick case locate, search by source-case number, local favorites). All processing happens in the user's browser over their own portal session.
```

Hebrew (matches the listing language):
```
כלי עבודה לנט המשפט: הורדה ושמירה של מסמכים ודיונים מתיקים — ל-ZIP עם אינדקס, ל-Google Drive או ליומן Google — ואיתור מהיר של תיקים. פועל רק בעמודי נט המשפט.
```

### Permission justifications

The manifest requests exactly `activeTab`, `storage`, `identity`, plus host
access to `https://*.court.gov.il/*` and `https://www.googleapis.com/*`. It
does **not** request `downloads`: files are saved with a Blob URL and an
anchor click. If the dashboard still shows a `downloads` justification from
an older version, it no longer applies.

**`activeTab`**
```
The content scripts (content/list-panel.js, content/hearings-panel.js, content/case-open.js, content/favorites.js, content/header-sync.js and the adapters under content/adapters/) read the document / hearing list on the Net HaMishpat page the user is currently viewing, to build the in-page selection panels. The toolbar popup uses activeTab to hand a quick-locate request or a source-case lookup to the Net HaMishpat tab the user has open. activeTab is used instead of the broader "tabs" permission because the extension only acts on the page the user already opened, after the user interacts with it.
```

**`storage`**
```
Stored locally in chrome.storage.local, never transmitted: the user's settings (download destinations, Drive folder, document format and file-naming options, Google Calendar choice and event templates, in-page vs floating layout, the on/off switch), the user's list of favorite cases, the results of a source-case lookup the user ran, and the resume record of an interrupted download (the ids of documents already saved, so a re-run continues where it stopped). No document content, cookies or credentials are stored.
```

**`identity`**
```
Used in background/service-worker.js (chrome.identity.getAuthToken) to obtain a Google OAuth token, ONLY when the user explicitly connects an optional Google destination — uploading files to their own Google Drive, or syncing their hearings to their own Google Calendar. Not used at all if the user stays on the default local-ZIP destination.
```

### Host permission justifications

**`https://*.court.gov.il/*`**
```
Net HaMishpat is served from three hosts on this domain: the public portal (www.court.gov.il, no login) and the two authenticated portals (securesso.court.gov.il and secure.court.gov.il, for national-ID and smart-card login). It is the same application on all three. The content scripts read the case document / hearing grids on these pages and re-issue the site's own requests to fetch the items the user selected, from the same origin and over the user's existing session. Nothing outside court.gov.il is touched.
```

**`https://www.googleapis.com/*`**
```
Used only when the user connects a Google destination: Drive uploads (files.create) and Calendar events. No Google call is made unless the user signs in and turns the destination on.
```

> NOTE (v0.17.4): the broad `optional_host_permissions` (`https://*/*`, `http://*/*`)
> was REMOVED. It previously backed an optional "send to my own API server"
> destination, which is now hidden from the UI. Removing it avoids the
> in-depth host-permission review.

### Google OAuth scopes (requested only on explicit sign-in)
- `https://www.googleapis.com/auth/drive.file`: access only files the extension created (Drive uploads).
- `https://www.googleapis.com/auth/drive.metadata.readonly`: read folder names for the optional custom-folder picker in Drive settings.
- `https://www.googleapis.com/auth/calendar`: create/update the user's hearing events in a calendar they choose. The sync also READS events in that calendar, limited to the date range of the hearings being synced, so a rescheduled hearing updates its existing entry instead of adding a duplicate.

### Data Usage Declarations (tick the boxes truthfully)

| Category | Collected? | Justification text |
|---|---|---|
| Personally identifiable information | **No** | The extension never reads names, IDs, emails, or auth credentials. |
| Health information | No | N/A. |
| Financial and payment information | No | N/A. |
| Authentication information | **No** | Does not read cookies, tokens, or login forms; it rides on the browser's existing session via `credentials: 'include'`. |
| Personal communications | No | N/A. |
| Location | No | N/A. |
| Web history | No | N/A. |
| User activity | No | No telemetry, no analytics, no off-device logging. |
| Website content | **Yes** | The content scripts read the case document / hearing list on the active page to build the selection UI. Selected items are fetched from `court.gov.il` (the source origin) and — only if the user enables those optional destinations — uploaded to the user's own Google Drive or written to the user's own Google Calendar. It is never sent to the developer or any analytics service. |

### Three certifications (all three must be checked YES)
- ✅ I do not sell or transfer user data to third parties, apart from the approved use cases described above.
- ✅ I do not use or transfer user data for purposes unrelated to the extension's single purpose.
- ✅ I do not use or transfer user data to determine creditworthiness or for lending.

---

## 2. Store listing — paste-ready, field by field

Source of truth for the copy: [`STORE_LISTING.md`](STORE_LISTING.md). Hebrew is
the primary listing language; English is the secondary one.

### Package-controlled fields (not editable in the dashboard)

| Field | Where it comes from | Current value | Proposed value |
|---|---|---|---|
| Title | `extension_name` in `src/_locales/he/messages.json` | `לץ המשפט` | unchanged |
| Summary | `extension_description` in `src/_locales/he/messages.json` (≤132) | `הורדה ושמירה של מסמכים ודיונים מתיקים בנט המשפט — לקובץ אחד עם אינדקס ו/או ל-Google Drive.` | `הורדת מסמכי תיק מנט המשפט ל-ZIP או ל-Drive, דיונים ל-CSV/ICS וליומן Google, יומן שופט/ת, איתור תיק ומועדפים. הכול מקומי בדפדפן.` (127 chars) |

In the current dashboard the title and summary are read from the uploaded
package's manifest, so the new summary reaches the store only with the
**next release** that changes `extension_description`. That isn't done in
this change, because a release (version bump + upload) needs your go-ahead.
Firefox reads the same string as the add-on's default summary. If your
dashboard turns out to let you edit the summary directly, paste the proposed
value there.

### Dashboard fields

**Description**: Hebrew listing. Paste the block under
`## עברית → ### Detailed description` in [`STORE_LISTING.md`](STORE_LISTING.md),
from "לץ המשפט מוסיף לנט המשפט…" through the "כלי עצמאי ולא רשמי…" line.

**Description**: English listing (Add language → English). Paste the block
under `## English → ### Detailed description`, from "לץ המשפט ("the Court
Jester")…" through the "An independent, unofficial tool…" line.

**Category**
```
Productivity
```

**Language**
```
Hebrew (עברית)
```

**Visibility**: keep the current setting. The last recorded value was
**Unlisted** (direct-link install only). Change it only if you mean to.

**Homepage URL**
```
https://www.z-g.co.il/court-downloader
```

**Support URL**: the old value pointed at the retired `court_downloader` repo.
```
https://github.com/zomer-g/letz-hamishpat-extension/issues
```

### Screenshots (1280×800, 24-bit PNG, no alpha): CWS takes at most 5

Delete the existing five, then upload in this order. All files are in
`docs/screenshots/`, generated by `src/marketing/generate.js`.

| Slot | File | Caption (for your own reference; CWS shows no captions) |
|---|---|---|
| 1 | `hero.png` | Overview: the eight tools on one card |
| 2 | `documents.png` | Documents panel: all decisions ticked, PDF/Word, ZIP + Drive |
| 3 | `hearings.png` | "הדיונים שלי" export: CSV/ICS and "ל-Google" |
| 4 | `judge.png` | Judge calendar, week view, on the public portal |
| 5 | `locate.png` | Quick locate + favorites |

Not used on CWS (the 5-slot limit), but available to swap in:
`calendar.png` (Google Calendar settings), `source-cases.png` (source-case
lookup), `floating.png` (floating window + resumable run).

### Other graphic assets (unchanged; not in this repo)
- Store icon 128×128 → `src/icons/128.png` (comes from the package).
- Small promo tile 440×280 and marquee 1400×560: the files listed here before
  (`marketing/cws/promo-*.png`) are not in this repo. Leave the tiles already
  uploaded in place. This refresh does not produce new ones.

---

## 3. Reviewer notes (paste into the "Notes to reviewer" field)
Paste the entire content of `REVIEWER_NOTES.md` (bundled in the extension package).

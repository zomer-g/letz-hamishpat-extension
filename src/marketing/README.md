# Store screenshots — generator

Dev-only. `src/build-zip.js` excludes this whole folder, so neither store
package changes. Output goes to `docs/screenshots/` (shared by both stores).

```bash
cd src
npm ci                                   # jsdom, for the fixtures
node marketing/generate.js               # all scenes
node marketing/generate.js judge locate  # just these
node marketing/generate.js --raw /tmp/x  # also save the un-framed captures
```

Needs Node 18+ and Playwright with Chromium (preinstalled in the cloud
sessions). Do not run `playwright install` there. Fonts come from Google Fonts
at render time; offline, the run still works but falls back to system fonts.

## What is real and what is a stand-in

| Part | Source |
|---|---|
| Panels, popup, judge calendar, floating window | **The real extension.** Content scripts and `toolbar.css` are loaded in `manifest.json` order (read at run time). The popup is the real `popup/popup.html` |
| Page behind the panels | The jsdom fixtures (`tests/fixtures/*`) plus `lib/skin.css`: a neutral portal-shaped page with no court logos |
| `chrome.*` | `lib/chrome-stub.js`, which uses the same storage semantics as `tests/helpers/env.js` |
| Network | Intercepted. Nothing goes to `court.gov.il`. Each scene answers or aborts the portal requests the extension makes |
| Data | `lib/data.js`, all fictional: placeholder-pattern case numbers (12345, 54321, 11111…) and placeholder names (פלוני, אלמוני, דוגמה) |

Every PNG is 1280×800, captured at deviceScaleFactor 1, and re-encoded by
`lib/png.js` as 24-bit RGB with no alpha channel.

## Scenes (`lib/scenes.js`)

| File | Shows | Notes |
|---|---|---|
| `hero.png` | Feature overview | Marketing card only, no capture |
| `documents.png` | Documents panel on a decisions list, all rows ticked, ZIP + Drive destinations | Real selection via the panel's own "סמן הכל" |
| `hearings.png` | "הדיונים שלי" export panel (CSV/ICS, "ל-Google") | Real user-mode panel on the lawyer report grid |
| `calendar.png` | Popup "יומן Google" tab | The saved calendar is seeded. No OAuth and no live sync |
| `judge.png` | Judge calendar, week view, public portal | **Fed directly** through `CD.openJudgeCalendar` (see below) |
| `locate.png` | Quick locate + favorites (expanded) | Favorites are seeded in storage. The typed number is fictional |
| `source-cases.png` | Popup "תיקי מקור" tab with results | **Results are seeded** (`cd_bulk_job`, see below) |
| `floating.png` | Floating window, interrupted run, public portal | A real PDF download run (see below) |

## Not rendered faithfully offline

- **Judge calendar contents.** In real use the runner collects the report
  day by day through live portal postbacks. Here the real calendar component
  gets a fictional week directly, so the collection step never runs.
- **Source-case lookup results.** The lookup drives the portal's own search
  screen across page loads, so the finished job is seeded into storage. The
  rendering is the popup's own.
- **Google Drive / Calendar.** There is no OAuth. The Drive chip and the
  saved-calendar name come from seeded settings. No sync result is shown.
- **The interrupted run (`floating.png`).** This is the extension's real PDF
  path, served by a local stand-in. Each document is one blank page. After 4
  documents the postback answers 401, which is how a dropped session looks,
  and the panel prints its own resume message.
- **Portal look.** The page chrome is a generic stand-in, not the portal's
  markup or CSS. Inline panel widths and positions next to the real AG-Grid
  can differ slightly. The header toggle has no real logo to perch on, so it
  sits in the generic top bar, and the clown hat isn't shown.
- **Fonts.** The panels ask for Rubik → Heebo → Segoe UI → Arial. Windows
  users normally get Segoe UI. Here "Arial" is aliased to Arimo, which has
  Arial's metrics and Hebrew glyphs, so text widths come close but are not
  identical to Segoe UI.
- **Firefox.** Only Chromium is rendered. The same panels run on Firefox from
  the same source, but no Firefox capture is made.
- **Native `<select>` popups** never appear in screenshots.
- **One masked example.** The quick-locate placeholder shipped in the code
  (`למשל 39163-07-22`) looks like a real case number, so the generator swaps
  only those digits for `12345-01-26` before capturing.

## Changing a screenshot

Edit the headline, sub-line, pills or steps in `lib/scenes.js`, re-run, then
**look at every image** before committing. Keep the copy in step with
`docs/chrome-web-store/STORE_LISTING.md` and `docs/firefox-amo/AMO_LISTING.md`.
Never put real case numbers, names or ID numbers in `lib/data.js`.

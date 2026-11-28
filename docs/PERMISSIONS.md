# Permissions — single reference

`src/manifest.json` is the source of truth. The Chrome and Firefox builds
declare the same `permissions` and `host_permissions`
(`tests/dual-build.test.js` pins this). `tests/docs-permissions.test.js` checks
that every doc with a permission table names each declared permission and
lists none that the manifest does not declare.

## Declared

| Key | Value | Why |
|---|---|---|
| `permissions` | `activeTab` | Read the list on the page the user is looking at. |
| `permissions` | `storage` | Configuration preferences and the resume record. Local only. |
| `permissions` | `identity` | Google OAuth for the optional Drive / Calendar destinations. Chrome uses `getAuthToken`, Firefox uses `launchWebAuthFlow`. |
| `host_permissions` | `https://*.court.gov.il/*` | Net HaMishpat: public `www.court.gov.il`, authenticated `securesso.court.gov.il` and `secure.court.gov.il`. |
| `host_permissions` | `https://www.googleapis.com/*` | Drive / Calendar, only when the user enables them. |
| `oauth2.scopes` (Chrome only) | `drive.file`, `drive.metadata.readonly`, `calendar` | Requested only on explicit sign-in. |

## Not declared

- `downloads`: files are saved with a Blob URL and an anchor download.
- `optional_host_permissions`: none. The broad `https://*/*` / `http://*/*`
  set was removed in v0.17.4.

When you change any of these, update every file listed in
`tests/docs-permissions.test.js` and review **both** stores' declarations
(CWS dashboard texts and the AMO reviewer-notes template).

## OPEN ITEM: the personal API-server destination

**Status:** disabled. **Owner:** maintainer decision needed.

The "send to my own API server" destination is hidden in the UI
(`display:none` on `#dest-server` and the server card in `options/options.html`
and `popup/popup.html`). Its code is still there:

- `options/options.js` (save + "test server") and `popup/popup.js`
  (`reqPerm`) call `chrome.permissions.request({ origins: [<endpoint origin>/*] })`.
  The manifest declares no `optional_host_permissions`, so MV3 rejects this
  call: an origin can only be requested at runtime if it is covered by
  `optional_host_permissions`.
- `content/list-panel.js` and `content/hearings-panel.js` still send
  `cd/uploadServer` when the stored settings have `destinations.server: true`
  and an endpoint. A user who turned this on before v0.17.4 may still have
  those settings. Without a host grant, the service worker's `fetch` to that
  endpoint is subject to CORS and will usually fail.

Options:

1. **Keep it disabled (current state, what the docs now say).** Optionally
   finish the job: clear `destinations.server` on settings load and remove
   or guard the `permissions.request` calls, so legacy settings can't trigger
   uploads. No store re-review is needed.
2. **Re-enable it with a narrow optional host permission.** The narrowest
   form is a fixed list of the endpoints actually in use, if there is one.
   Arbitrary user-typed endpoints need at least
   `optional_host_permissions: ["https://*/*"]` (HTTPS only, no `http://`).
   Any wildcard host, even an
   optional one, triggers the CWS in-depth review that v0.17.4 avoided, and
   both stores' declarations and these docs must be updated. **Do not add
   broad hosts without the maintainer's explicit approval.**

Until the maintainer chooses, treat the feature as disabled.

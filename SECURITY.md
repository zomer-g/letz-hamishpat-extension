# Security Policy

## Reporting a vulnerability

If you find a security issue in this extension — anything that could leak a
user's court data, execute remote code, or act on the user's authenticated
session beyond what the UI exposes — please **do not open a public issue**.

Report it privately via the contact form at
[z-g.co.il](https://www.z-g.co.il/court-downloader) or by opening a
[GitHub security advisory](../../security/advisories/new) on this repository.
You should receive a response within a few days.

## Scope & design guarantees

- The extension has **no server of its own** and sends no telemetry.
- All processing is client-side, inside the user's existing authenticated
  session. The extension never reads or transmits cookies or credentials, and
  never performs authentication on the user's behalf.
- Optional destinations (personal API server, Google Drive/Calendar) activate
  only when the user configures them, with the user's own credentials.
- The personal API server key is encrypted at rest (AES-GCM, WebCrypto). The
  encryption key is a non-extractable `CryptoKey` in the extension origin's
  IndexedDB, which content scripts cannot reach; `chrome.storage.local` holds
  only ciphertext + a per-save random IV (`cd_api_secrets`), never inside
  `cd_settings`. It is decrypted only in the background worker, in
  `uploadToServer` and `testServer`; content scripts send only the profile
  name and the file, and the worker uses the endpoint saved in settings, not
  one supplied by the page. Key management messages are accepted only from
  extension pages. The key is redacted from error messages and never logged,
  displayed, synced (`chrome.storage.sync` is not used) or exported.
- Known limit, by design: an extension cannot hide a secret from its own
  code. Anyone who can run code inside the extension's own origin (e.g. with
  control of the running browser profile) can use the key. The protection is
  against plain-text-on-disk exposure and against the court web page.
- No remote code: all libraries (jsPDF, JSZip) are bundled in `vendor/`.
  A PR that introduces a remote script/CDN reference will be rejected.

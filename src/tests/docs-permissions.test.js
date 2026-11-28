// Pins the permission tables in the store / privacy docs to manifest.json.
//
// The docs drifted once (a `downloads` permission and broad optional hosts
// that the manifest no longer declared). Every doc that lists permissions must
// name each declared permission and host, and must not list a permission row
// the manifest does not declare.

const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const DOCS = [
  'PRIVACY_POLICY.md',
  'docs/site/privacy.md',
  'docs/chrome-web-store/REVIEWER_NOTES.md',
  'docs/chrome-web-store/CWS_DASHBOARD_TEXTS.md',
  'docs/firefox-amo/AMO_REVIEWER_NOTES.md',
  'docs/firefox-amo/REVIEWER_NOTES_TEMPLATE.md',
  'docs/PERMISSIONS.md',
];

async function run(t) {
  const mf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  const declared = [].concat(mf.permissions || [], mf.host_permissions || [],
    mf.optional_permissions || [], mf.optional_host_permissions || []);

  t.section('docs: permission tables match manifest.json');
  for (const rel of DOCS) {
    const abs = path.join(REPO, rel);
    if (!fs.existsSync(abs)) { t.ok(rel + ' exists', false); continue; }
    const text = fs.readFileSync(abs, 'utf8');
    for (const p of declared) t.ok(rel + ' mentions ' + p, text.includes(p));
    // A table row or justification heading for a permission that is not declared.
    const rows = text.split('\n').filter((l) => /^\|\s*`downloads`/.test(l) || /^\*\*`downloads`\*\*/.test(l));
    if (!mf.permissions.includes('downloads')) t.eq(rel + ' has no `downloads` row', rows.length, 0);
    if (!mf.optional_host_permissions) {
      const opt = text.split('\n').filter((l) => /^\|\s*(optional|מארחים אופציונליים)/.test(l));
      t.eq(rel + ' has no optional-host row', opt.length, 0);
    }
  }
}

module.exports = { run };

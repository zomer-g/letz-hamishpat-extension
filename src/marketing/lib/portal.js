// Builds a portal-shaped page around a fixture body, then wires in the
// extension exactly as the manifest declares it: the content-script CSS, the
// document_start scripts in <head>, and the document_idle scripts — in manifest
// order — at the end of <body>. Reading the list from manifest.json means a
// new or reordered content script is picked up without touching this file.

const fs = require('fs');
const path = require('path');
const { SRC } = require('./server.js');

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));

function contentScripts() {
  const start = [], idle = [], css = [];
  for (const cs of manifest.content_scripts || []) {
    (cs.css || []).forEach((c) => css.push(c));
    (cs.js || []).forEach((j) => (cs.run_at === 'document_start' ? start : idle).push(j));
  }
  return { start, idle, css };
}

// Pull the <body> contents out of a full fixture document.
function bodyOf(html) {
  const m = String(html).match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return m ? m[1] : String(html);
}

// The secured header's case-locator strip, with the element ids the
// quick-locate and favorites scripts look for (same ids as the jsdom suite).
function locatorStrip(prefix) {
  const P = prefix || '_ctl0_Header_CaseLocatorHeaderUC2_';
  return '<div class="mk-locator">' +
    '<span>איתור תיק:</span>' +
    '<input type="radio" id="' + P + 'BamaCaseIdentifierOptionBoxHT" checked>' +
    '<select id="' + P + 'NumeratorGroupTypeComboBoxHT"><option value="1">תיק בית משפט</option></select>' +
    '<input type="text" maxlength="6" id="' + P + 'BamaCaseNumberTextBoxHT" placeholder="מספר">' +
    '<input type="text" maxlength="5" id="' + P + 'BamaMonthYearTextBoxHT" placeholder="חודש-שנה">' +
    '<input type="submit" value="אתר" id="' + P + 'SearchHeaderCaseButton">' +
  '</div>';
}

// opts: { title, body, fontsCss, locator: bool, nav: [..], user }
function page(opts) {
  const cs = contentScripts();
  const nav = (opts.nav || ['אזור אישי', 'תיקים', 'דיונים', 'דוחות']).map((n) => '<span>' + n + '</span>').join('');
  return '<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8">' +
    '<title>' + (opts.title || 'נט המשפט') + '</title>' +
    (opts.fontsCss ? '<style>' + opts.fontsCss + '</style>' : '') +
    '<link rel="stylesheet" href="/__mk__/lib/skin.css">' +
    cs.css.map((c) => '<link rel="stylesheet" href="/__ext__/' + c + '">').join('') +
    cs.start.map((j) => '<script src="/__ext__/' + j + '"></script>').join('') +
    '</head><body>' +
    '<div class="mk-top"><span class="mk-top__brand">נט המשפט</span><span class="mk-top__nav">' + nav + '</span>' +
      '<span class="mk-top__user">' + (opts.user || 'משתמש/ת לדוגמה') +
        (opts.locator === false ? '' : ' · <a id="lnkExit" href="#" style="color:#fff">יציאה</a>') + '</span></div>' +
    '<table class="mk-layout"><tbody>' +
      (opts.locator === false ? '' : '<tr id="_ctl0_tr_Header"><td>' + locatorStrip(opts.locatorPrefix) + '</td></tr>') +
      '<tr><td class="mk-main">' + opts.body + '</td></tr>' +
    '</tbody></table>' +
    cs.idle.map((j) => '<script src="/__ext__/' + j + '"></script>').join('') +
    '</body></html>';
}

module.exports = { page, bodyOf, locatorStrip, contentScripts, manifest };

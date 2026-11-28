// Fictional sample data for the store screenshots. Every name, case number,
// ID and judge below is invented: case numbers use the 12345 / 54321 / 11111 /
// 22222 placeholder pattern and parties are the Hebrew placeholders
// (פלוני, אלמוני, ישראלי, "דוגמה בע"מ"). Do not replace them with real cases.
// Court names are the public names of real courts (institutions, not people).

const CASE = { type: 'ת"א', id: '12345-01-26', parties: 'פלוני נ\' דוגמה בע"מ ואח\'', court: 'בית משפט השלום בתל אביב - יפו' };

// Decisions list (fixtures.decisionsPage rows).
const DECISIONS = [
  ['החלטה על בקשה לארכת מועד להגשת כתב הגנה', '18/03/2026'],
  ['החלטה בדבר קדם משפט', '02/03/2026'],
  ['החלטה על בקשה לגילוי מסמכים ספציפיים', '24/02/2026'],
  ['החלטה בדבר צירוף צד שלישי', '11/02/2026'],
  ['החלטה על בקשה למתן צו מניעה זמני', '29/01/2026'],
  ['החלטה - הוראות להגשת תצהירי עדות ראשית', '21/01/2026'],
  ['החלטה בבקשה לפטור מאגרה', '14/01/2026'],
  ['החלטה על פתיחת תיק', '07/01/2026'],
  ['החלטה בבקשה דחופה', '06/01/2026'],
  ['החלטה - הפניה לגישור', '05/01/2026'],
].map(([name, date], i) => ({ DocumentID: 900100 + i, name, date, signer: 'השופטת רות דוגמה', idc: true }));

// "הדיונים שלי" — cross-case hearings list (user mode: has a מספר תיק column).
const MY_HEARINGS = [
  ['12345-01-26', 'פלוני נ\' דוגמה בע"מ', '06/04/2026', '09:00', 'קדם משפט', 'בית משפט השלום בתל אביב - יפו', 'רות דוגמה'],
  ['54321-02-26', 'אלמוני נ\' מדינת ישראל', '08/04/2026', '11:30', 'דיון הוכחות', 'בית המשפט המחוזי מרכז-לוד', 'דן פלוני'],
  ['11111-12-25', 'ישראלי נ\' חברה לדוגמה בע"מ', '13/04/2026', '08:30', 'קדם משפט', 'בית משפט השלום בירושלים', 'מיכל ישראלי'],
  ['22222-11-25', 'כהן לדוגמה נ\' לוי לדוגמה', '15/04/2026', '10:00', 'תזכורת', 'בית משפט השלום בחיפה', 'יואב אלמוני'],
  ['33333-10-25', 'דוגמה בע"מ נ\' פלונית', '20/04/2026', '12:15', 'דיון בבקשה', 'בית המשפט המחוזי תל אביב - יפו', 'נועה דוגמה'],
  ['12345-01-26', 'פלוני נ\' דוגמה בע"מ', '27/04/2026', '09:30', 'דיון הוכחות', 'בית משפט השלום בתל אביב - יפו', 'רות דוגמה'],
  ['44444-09-25', 'אלמונית נ\' ישראלי', '04/05/2026', '13:00', 'מעקב', 'בית משפט השלום בבאר שבע', 'עמית פלוני'],
];

// Judge calendar: a fictional judge's week of hearings.
function judgeWeek() {
  const types = ['קדם משפט', 'הוכחות', 'תזכורת', 'דיון בבקשה', 'גישור', 'מעקב'];
  const kinds = ['ת"א', 'תא"מ', 'ת"ק', 'בש"א', 'ה"פ'];
  const parties = [
    'פלוני נ\' אלמוני', 'דוגמה בע"מ נ\' ישראלי', 'כהן לדוגמה נ\' לוי', 'אלמונית נ\' חברה לדוגמה',
    'ישראלי נ\' פלונית', 'מדינת ישראל נ\' דוגמה', 'לוי לדוגמה נ\' כהן', 'פלונית נ\' דוגמה בע"מ',
  ];
  const days = ['05/04/2026', '06/04/2026', '07/04/2026', '08/04/2026', '09/04/2026'];
  const slots = ['08:30', '09:00', '09:30', '10:30', '11:00', '12:00', '13:00'];
  // Placeholder-pattern serials only, so no generated number can be a real case.
  const serials = ['11111', '22222', '33333', '44444', '55555', '66666', '77777', '88888', '99999', '12345',
    '23456', '34567', '45678', '56789', '54321', '65432', '76543', '87654', '98765', '10101', '20202', '30303', '40404'];
  const out = [];
  let n = 0;
  days.forEach((date, di) => {
    const count = [5, 4, 6, 3, 5][di];
    for (let k = 0; k < count; k++) {
      const serial = serials[n % serials.length];
      const mm = String(((n * 5) % 12) + 1).padStart(2, '0');
      out.push({
        date, time: slots[(k + di) % slots.length],
        caseId: kinds[n % kinds.length] + ' ' + serial + '-' + mm + '-25',
        caseName: parties[n % parties.length],
        sittingType: types[(n + di) % types.length],
      });
      n++;
    }
  });
  out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return out;
}

const FAVORITES = [
  { id: '12345-01-26', type: 'ת"א', name: 'פלוני נ\' דוגמה בע"מ ואח\'' },
  { id: '54321-02-26', type: 'ע"א', name: 'אלמוני נ\' מדינת ישראל' },
  { id: '11111-12-25', type: 'תא"מ', name: 'ישראלי נ\' חברה לדוגמה בע"מ' },
  { id: '22222-11-25', type: 'ה"פ', name: 'כהן לדוגמה נ\' לוי לדוגמה' },
].map((f, i) => Object.assign({ ts: 1767000000000 - i * 86400000 }, f));

// Popup "תיקי מקור" tab: a finished lookup job (shape read by popup.js render()).
const BULK_JOB = {
  token: 'bscreenshot', type: '2', typeLabel: 'תיק משטרתי (פל"א)',
  queue: [], current: null, phase: 'done', state: 'done', total: 4, doneCount: 4, at: 1767000000000,
  rows: [
    { source: '11111/2025', caseType: 'ת"פ', caseNumber: '12345-03-25', court: 'בית משפט השלום בתל אביב - יפו', status: 'פתוח' },
    { source: '11111/2025', caseType: 'מ"ת', caseNumber: '12346-03-25', court: 'בית משפט השלום בתל אביב - יפו', status: 'סגור' },
    { source: '22222/2025', caseType: 'ת"פ', caseNumber: '54321-06-25', court: 'בית משפט השלום בחיפה', status: 'פתוח' },
    { source: '33333/2024', caseType: '', caseNumber: '', court: '', status: 'לא נמצאו תיקים' },
    { source: '44444/2025', caseType: 'עפ"ג', caseNumber: '22222-09-25', court: 'בית המשפט המחוזי מרכז-לוד', status: 'פתוח' },
  ],
};

module.exports = { CASE, DECISIONS, MY_HEARINGS, judgeWeek, FAVORITES, BULK_JOB };

/* SummaryParser (src/clinical/summary-parser.js): the clean-up and parser behind the patient form's
 * "Paste a summary to fill the fields" box. The clean-up cases were the dictation tests before voice
 * input was removed; the expected text is unchanged. */
const CLEANUP = [
  // "colon" and "period" stay words after anatomy or a clinical noun, and become punctuation otherwise
  ['mass in the sigmoid colon', 'mass in the sigmoid colon'],
  ['plan colon start lasix', 'plan: start furosemide'],
  ['refractory period', 'refractory period'],
  ['we will repeat period', 'we will repeat.'],
  // "as part of" is not insulin aspart; "as part" before a dose is
  ['as part of the workup', 'as part of the workup'],
  ['give as part 10 units', 'give aspart 10 units'],
  // "dig" becomes digoxin only before level / toxicity / a number
  ['check dig level tomorrow', 'check digoxin level tomorrow'],
  ['dig toxicity', 'digoxin toxicity'],
  // numbers, ratios and lab shorthand
  ['bp 120 over 80 heart rate 88', 'bp 120/80 HR 88'],
  ['potassium 3 point 4 replete', 'K 3.4 replete'],
  ['sodium 128 creatinine 1 point 2', 'Na 128 Cr 1.2'],
  ['troponin times 2', 'troponin x2'],
  ['lasix 40 mg iv', 'furosemide 40 mg iv'],
  ['new line follow up', '\n follow up'],
];

CLEANUP.forEach(([spoken, expected]) => {
  test(`summary clean-up: "${spoken}"`, () => {
    assertEqual(SummaryParser.normalize(spoken), expected, 'formatted');
  });
});

test('summary clean-up: empty input gives an empty string', () => {
  assertEqual(SummaryParser.normalize(''), '', 'empty');
  assertEqual(SummaryParser.normalize(null), '', 'null');
});

test('summary clean-up: brand names become generic names', () => {
  assertEqual(SummaryParser.normalize('start zosyn 4.5 g'), 'start piperacillin-tazobactam 4.5 g', 'built-in fix');
});

test('summary parser: a pasted summary fills the patient form fields', () => {
  // Fictional patient.
  const r = SummaryParser.parse('Room 415B, Testpatient Bravo, 72 year old man, DNR DNI, allergic to penicillin, '
    + 'admitted for septic pneumonia. Potassium 3.4, plan recheck BMP.');
  assertEqual(r.room, '415B', 'room');
  assertEqual(r.name, 'Testpatient Bravo', 'name');
  assertEqual(r.age, 72, 'age');
  assertEqual(r.sex, 'M', 'sex');
  assertEqual(r.codeStatus, 'DNR / DNI', 'code status');
  assertEqual(r.allergies, 'penicillin', 'allergies');
  assertEqual(r.primaryDx, 'Septic pneumonia', 'diagnosis');
});

test('summary parser: empty text gives empty lists', () => {
  const r = SummaryParser.parse('');
  assertEqual(r.tasks.length, 0, 'tasks');
  assertEqual(r.consults.length, 0, 'consults');
});

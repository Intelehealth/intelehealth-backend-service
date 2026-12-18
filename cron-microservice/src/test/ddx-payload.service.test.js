const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
  buildCaseHistory,
  buildCasePayload,
  hashPayload,
  JSON_SUMMARY_CONCEPT_UUID,
} = require('../crons/services/ddx-payload.service');

const summary = { extraction: { demographic: { age: 30 }, chief_complaint: 'fever' } };

const jsonObs = (value, { uuid = JSON_SUMMARY_CONCEPT_UUID, name = 'JSON Format Visit Summary' } = {}) => ({
  value_text: value,
  value_numeric: null,
  encounter_type_name: 'ADULTINITIAL',
  concept: { uuid, names: [{ name, locale_preferred: 1, concept_name_type: 'FULLY_SPECIFIED' }] },
});

const baseRows = [
  {
    value_text: 'fever',
    value_numeric: null,
    encounter_type_name: 'ADULTINITIAL',
    concept: { uuid: 'c-1', names: [{ name: 'CURRENT COMPLAINT', locale_preferred: 1, concept_name_type: 'FULLY_SPECIFIED' }] },
  },
];

const visit = (...extra) => ({ person: { gender: 'F', birthdate: '1990-01-01' }, obsRows: [...baseRows, ...extra] });

test('flag off returns the legacy string unchanged', () => {
  const v = visit(jsonObs(JSON.stringify(summary)));
  const built = buildCasePayload(v, { jsonEnabled: false });
  assert.equal(built.source, 'text');
  assert.equal(built.reason, 'flag off');
  assert.equal(built.casehistory, buildCaseHistory(v));
});

test('flags on with the obs present returns the JSON string', () => {
  const built = buildCasePayload(visit(jsonObs(JSON.stringify(summary))), { jsonEnabled: true });
  assert.equal(built.source, 'json');
  assert.equal(typeof built.casehistory, 'string');
  assert.deepEqual(JSON.parse(built.casehistory), summary);
});

test('obs is matched by concept name when the uuid is absent', () => {
  const obs = jsonObs(JSON.stringify(summary), { uuid: null });
  const built = buildCasePayload(visit(obs), { jsonEnabled: true });
  assert.equal(built.source, 'json');
});

test('an obs with another concept uuid is ignored', () => {
  const built = buildCasePayload(visit(jsonObs(JSON.stringify(summary), { uuid: 'other' })), { jsonEnabled: true });
  assert.equal(built.source, 'text');
  assert.equal(built.reason, 'obs missing');
});

test('flags on with the obs missing falls back to the string', () => {
  const v = visit();
  const built = buildCasePayload(v, { jsonEnabled: true });
  assert.equal(built.source, 'text');
  assert.equal(built.reason, 'obs missing');
  assert.equal(built.casehistory, buildCaseHistory(v));
});

test('malformed or non-object JSON falls back to the string', () => {
  for (const bad of ['{not json', 'null', '"text"', '42']) {
    const built = buildCasePayload(visit(jsonObs(bad)), { jsonEnabled: true });
    assert.equal(built.source, 'text');
    assert.equal(built.reason, 'parse error');
    assert.equal(typeof built.casehistory, 'string');
  }
});

test('hash of an object equals the hash of its JSON string and is stable', () => {
  const expected = crypto.createHash('sha256').update(JSON.stringify(summary)).digest('hex');
  assert.equal(hashPayload(summary), expected);
  assert.equal(hashPayload(summary), hashPayload(JSON.stringify(summary)));
  assert.equal(hashPayload(summary), hashPayload({ ...summary }));
});

const { englishText } = require('../crons/services/ddx-payload.service');

const sectionRow = (name, value) => ({
  value_text: value,
  value_numeric: null,
  encounter_type_name: 'ADULTINITIAL',
  concept: { uuid: `c-${name}`, names: [{ name, locale_preferred: 1, concept_name_type: 'FULLY_SPECIFIED' }] },
});

const bilingual = (en, mr) => JSON.stringify({ en, 'l-mr': mr });

const sectionVisit = (rows) => ({ uuid: 'visit-1', person: { gender: 'M', birthdate: '2006-01-01' }, obsRows: rows });

test('bilingual sections send only the English text', () => {
  const history = buildCaseHistory(
    sectionVisit([
      sectionRow('CURRENT COMPLAINT', bilingual('<b>Leg Pain</b>:<br/>• Duration - 2 Days.\n', 'पाय वेदना')),
      sectionRow('PHYSICAL EXAMINATION', bilingual('• Eyes: no jaundice seen.', 'डोळे')),
      sectionRow('FAMILY HISTORY', bilingual('• None.\n', 'नाही')),
      sectionRow('MEDICAL HISTORY', bilingual('• Allergies - No known allergies.', 'एलर्जी')),
    ])
  );
  assert.match(history, /Chief_complaint: \*\*Leg Pain\*\*:\n• Duration - 2 Days\./);
  assert.match(history, /Physical_examination: • Eyes: no jaundice seen\./);
  assert.match(history, /Family_history: • None\./);
  assert.match(history, /Medical_history: • Allergies - No known allergies\./);
  assert.doesNotMatch(history, /"en"|l-mr|[ऀ-ॿ]/);
});

test('englishText handles falsy and non string values', () => {
  assert.equal(englishText(null), '');
  assert.equal(englishText(undefined), '');
  assert.equal(englishText(''), '');
  assert.equal(englishText('   '), '');
  assert.equal(englishText(0), '0');
  assert.equal(englishText(37.5), '37.5');
  assert.equal(englishText(false), 'false');
  assert.equal(englishText({ en: 'fever' }), 'fever');
});

test('englishText leaves plain text unchanged', () => {
  assert.equal(englishText('fever for 2 days'), 'fever for 2 days');
});

test('englishText parses JSON holding raw newlines', () => {
  assert.equal(englishText('{"en":"line one\nline two\t.","l-mr":"ओळ\nदोन"}'), 'line one\nline two\t.');
});

test('englishText returns unparseable text unchanged', () => {
  assert.equal(englishText('{not json at all'), '{not json at all');
});

test('englishText falls back to another language when en is unusable', () => {
  assert.equal(englishText(JSON.stringify({ en: '', 'l-mr': 'ताप' })), 'ताप');
  assert.equal(englishText(JSON.stringify({ en: null, 'l-mr': 'ताप' })), 'ताप');
  assert.equal(englishText(JSON.stringify({ 'l-mr': 'ताप' })), 'ताप');
  assert.equal(englishText(JSON.stringify({ en: 5, 'l-mr': 'ताप' })), 'ताप');
});

test('englishText returns empty when no language has text', () => {
  assert.equal(englishText('{}'), '');
  assert.equal(englishText(JSON.stringify({ en: '', 'l-mr': '  ' })), '');
});

test('missing section rows and null values build empty sections', () => {
  const history = buildCaseHistory(sectionVisit([sectionRow('CURRENT COMPLAINT', null)]));
  assert.match(history, /Chief_complaint: \n/);
  assert.match(history, /Medical_history: \n/);
});

'use strict';
const { axiosInstance } = require('../handlers/helper');

/**
 * Turn only (IS_TURN_SERVER=true): the doctor's intake-satisfaction feedback, given after
 * sharing a prescription. Saved as one OpenMRS obs per visit: concept "Doctor Intake Feedback"
 * (Text), value = the answers as JSON, on the visit's Visit Complete encounter.
 */

// The obs goes on the Visit Complete encounter: it exists once the prescription is shared, and
// the obs gets its date, so it is accepted even after the visit has been auto-ended.
const { DOCTOR_INTAKE_FEEDBACK } = require('../constants/turn.constant');
const { CONCEPT_UUID, ENCOUNTER_TYPE_UUID } = DOCTOR_INTAKE_FEEDBACK;

const REST = '/openmrs/ws/rest/v1';

const isEnabled = () => process.env.IS_TURN_SERVER === 'true';

// Option codes per question. Keep in sync with the webapp's
// doctor-intake-feedback.component.ts. 'other' needs the matching *_other text.
const OPTIONS = {
  intake_completeness: [
    'all_available',
    'most_available',
    'inaccurate_patient_input',
    'unclear_insufficient',
    'other'
  ],
  ai_recommendation: [
    'relevant_aligned',
    'identified_important',
    'partly_relevant',
    'not_relevant',
    'inaccurate_patient_input',
    'inaccurate_ayu_insufficient',
    'not_referred',
    'other'
  ],
  time_effort: [
    'reduced_history_time',
    'reduced_questions',
    'focus_assessment',
    'reduced_repetition',
    'no_difference',
    'increased_verify',
    'increased_incomplete',
    'other'
  ]
};

const OPTIONAL = ['time_effort'];
const OTHER_TEXT_LIMIT = 1000;
const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * Checks the body and returns { error } or { row } with only the known fields.
 */
function validate(body) {
  for (const f of ['visit_uuid', 'patient_uuid', 'doctor_uuid']) {
    if (!body[f] || typeof body[f] !== 'string') return { error: `Missing required field: ${f}` };
  }
  if (!UUID_RE.test(body.visit_uuid)) return { error: 'Invalid visit_uuid' };

  const row = {
    visit_uuid: body.visit_uuid,
    patient_uuid: body.patient_uuid,
    doctor_uuid: body.doctor_uuid
  };

  for (const [field, codes] of Object.entries(OPTIONS)) {
    const value = body[field];
    const otherField = `${field}_other`;
    if (value === undefined || value === null || value === '') {
      if (!OPTIONAL.includes(field)) return { error: `Missing required field: ${field}` };
      row[field] = null;
      row[otherField] = null;
      continue;
    }
    if (!codes.includes(value)) return { error: `Invalid value for ${field}` };
    row[field] = value;
    if (value === 'other') {
      const text = typeof body[otherField] === 'string' ? body[otherField].trim() : '';
      if (!text) return { error: `Please specify ${otherField}` };
      row[otherField] = text.slice(0, OTHER_TEXT_LIMIT);
    } else {
      row[otherField] = null;
    }
  }

  const rating = Number(body.overall_satisfaction);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: 'overall_satisfaction must be 1 to 5' };
  }
  row.overall_satisfaction = rating;

  return { row };
}

/**
 * The visit's (non-voided) feedback encounter and the feedback obs already on it, if any.
 */
async function findTarget(visitUuid) {
  const v =
    'custom:(uuid,patient:(uuid),encounters:(uuid,encounterDatetime,voided,encounterType:(uuid),' +
    'obs:(uuid,value,voided,concept:(uuid))))';
  const { data: visit } = await axiosInstance.get(`${REST}/visit/${visitUuid}?v=${v}`);
  const encounter = (visit.encounters || [])
    .filter((e) => !e.voided && e.encounterType?.uuid === ENCOUNTER_TYPE_UUID)
    .sort((a, b) => new Date(b.encounterDatetime) - new Date(a.encounterDatetime))[0];
  if (!encounter) return { visit };
  const obs = (encounter.obs || []).find((o) => !o.voided && o.concept?.uuid === CONCEPT_UUID);
  return { visit, encounter, obs };
}

const parseValue = (value) => {
  try {
    return JSON.parse(value);
  } catch (e) {
    return { raw: value };
  }
};

/**
 * One obs per visit: a second submit for the same visit replaces the answers.
 * Throws an Error with .status for request problems (400/409).
 */
async function upsert(row) {
  const { visit, encounter, obs } = await findTarget(row.visit_uuid);
  if (visit.patient?.uuid && visit.patient.uuid !== row.patient_uuid) {
    throw Object.assign(new Error('patient_uuid does not match the visit'), { status: 400 });
  }
  if (!encounter) {
    throw Object.assign(
      new Error('Prescription not shared yet for this visit, feedback cannot be saved'),
      { status: 409 }
    );
  }

  const { visit_uuid, patient_uuid, ...answers } = row;
  const value = JSON.stringify({ ...answers, submitted_at: new Date().toISOString() });

  if (obs) {
    // OpenMRS keeps the old value as a voided obs and returns the new one.
    const { data } = await axiosInstance.post(`${REST}/obs/${obs.uuid}`, { value });
    return { obsUuid: data.uuid, encounterUuid: encounter.uuid, updated: true };
  }
  const { data } = await axiosInstance.post(`${REST}/obs`, {
    person: visit.patient?.uuid || patient_uuid,
    concept: CONCEPT_UUID,
    encounter: encounter.uuid,
    // Dated with the encounter, so it is valid even after the visit has ended.
    obsDatetime: encounter.encounterDatetime,
    value
  });
  return { obsUuid: data.uuid, encounterUuid: encounter.uuid, updated: false };
}

/**
 * The saved answers for a visit, or null.
 */
async function getByVisit(visitUuid) {
  if (!UUID_RE.test(visitUuid || '')) {
    throw Object.assign(new Error('Invalid visit uuid'), { status: 400 });
  }
  const { obs } = await findTarget(visitUuid);
  return obs ? { obsUuid: obs.uuid, ...parseValue(obs.value) } : null;
}

module.exports = { OPTIONS, CONCEPT_UUID, isEnabled, validate, upsert, getByVisit };

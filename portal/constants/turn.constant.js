/**
 * Turn (IS_TURN_SERVER) constants. Same UUIDs on testturn, staging and turn.
 */
module.exports = {
  // Doctor intake-satisfaction feedback, saved as an OpenMRS obs.
  DOCTOR_INTAKE_FEEDBACK: {
    // Concept "Doctor Intake Feedback" (Text)
    CONCEPT_UUID: '9df571da-5654-402e-88ca-ae97f8567d3b',
    // Encounter type the obs is saved on: Visit Complete
    ENCOUNTER_TYPE_UUID: 'bd1fbfaa-f5fb-4ebd-b75c-564506fc309e',
  },
};

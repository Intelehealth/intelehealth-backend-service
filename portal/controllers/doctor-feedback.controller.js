'use strict';
const doctorFeedbackService = require('../services/doctor-feedback.service');
const { logStream } = require('../logger/index');

// Turn only: the routes answer 404 unless IS_TURN_SERVER=true.
const notEnabled = (res) =>
  res.status(404).json({ success: false, message: 'Doctor feedback is not enabled on this server' });

const errorStatus = (err) => (err.status >= 400 && err.status < 500 ? err.status : 500);

const save = async (req, res) => {
  if (!doctorFeedbackService.isEnabled()) return notEnabled(res);
  try {
    const { error, row } = doctorFeedbackService.validate(req.body || {});
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const saved = await doctorFeedbackService.upsert(row);
    return res.status(200).json({ success: true, data: saved });
  } catch (err) {
    const status = errorStatus(err);
    logStream(
      'error',
      `save error (visit ${req.body?.visit_uuid}): ${err.message} ${JSON.stringify(err.response?.data?.error?.message || '')}`,
      'DoctorFeedback'
    );
    return res.status(status).json({
      success: false,
      message: status === 500 ? 'Could not save feedback' : err.message
    });
  }
};

const getByVisit = async (req, res) => {
  if (!doctorFeedbackService.isEnabled()) return notEnabled(res);
  try {
    const data = await doctorFeedbackService.getByVisit(req.params.visitUuid);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    const status = errorStatus(err);
    logStream('error', `getByVisit error: ${err.message}`, 'DoctorFeedback');
    return res.status(status).json({
      success: false,
      message: status === 500 ? 'Could not read feedback' : err.message
    });
  }
};

module.exports = { save, getByVisit };

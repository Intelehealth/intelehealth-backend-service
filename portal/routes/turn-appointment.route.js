const express = require("express");
const {
  getAvailableSlots,
  getUserAppointmentSlots,
  bookAppointment,
  getDoctorAvailability,
} = require("../controllers/turn-appointment.controller");
const turnAuthMiddleware = require("../middleware/turn-auth");
const authMiddleware = require("../middleware/auth");
const router = express.Router();

// The Doctor Availability page exists only on the Turn server.
const turnServerOnly = (req, res, next) => {
  if (process.env.IS_TURN_SERVER !== "true") {
    return res.status(404).json({ status: false, message: "Not available on this server." });
  }
  next();
};

router.get("/getAvailableSlots", [turnAuthMiddleware, getAvailableSlots]);
router.get("/getUserAppointmentSlots/:userUuid", [turnAuthMiddleware, getUserAppointmentSlots]);
router.post("/bookAppointment", [turnAuthMiddleware, bookAppointment]);
// Called by the doctor webapp (admin login), so it uses the portal JWT, not the Turn webhook auth.
router.get("/getDoctorAvailability", [turnServerOnly, authMiddleware, getDoctorAvailability]);

module.exports = router;

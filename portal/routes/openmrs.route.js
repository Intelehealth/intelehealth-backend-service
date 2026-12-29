const express = require("express");
const router = express.Router();
const {
  getVisitCounts,
  getFollowUpVisit,
  getAwaitingVisits,
  getPriorityVisits,
  getInProgressVisits,
  getCompletedVisits,
  getEndedVisits,
  getFollowUpVisits
} = require("../controllers/openMrs.controller");
const { getReferredVisits } = require("../controllers/openMrs.controller");
const authMiddleware = require("../middleware/auth");
const { getSummary: getAchievementSummary } = require("../controllers/achievement.controller");

router.get("/getVisitCounts", [authMiddleware, getVisitCounts]);
router.get("/getFollowUpVisit/:providerId", [authMiddleware, getFollowUpVisit]);

/**
 * Visit APIs
 */
router.get("/getAwaitingVisits", [authMiddleware, getAwaitingVisits]);
router.get("/getPriorityVisits", [authMiddleware, getPriorityVisits]);
router.get("/getInProgressVisits", [authMiddleware, getInProgressVisits]);
router.get("/getCompletedVisits", [authMiddleware, getCompletedVisits]);
router.get("/getEndedVisits", [authMiddleware, getEndedVisits]);
router.get("/getFollowUpVisits", [authMiddleware, getFollowUpVisits]);
router.get("/getReferredVisits", [authMiddleware, getReferredVisits]);

/**
 * Achievements API
 */
router.get("/achievements/summary", [authMiddleware, getAchievementSummary]);

module.exports = router;

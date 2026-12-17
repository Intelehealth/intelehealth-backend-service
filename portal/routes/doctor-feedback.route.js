'use strict';
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { save, getByVisit } = require('../controllers/doctor-feedback.controller');

// Turn only (IS_TURN_SERVER=true): doctor's intake-satisfaction feedback after sharing a
// prescription, saved as an OpenMRS obs. Other servers get 404.
router.post('/', [authMiddleware, save]);
router.get('/visit/:visitUuid', [authMiddleware, getByVisit]);

module.exports = router;

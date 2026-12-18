"use strict";
const cron = require("node-cron");
const { Op } = require("sequelize");
const { appointments } = require("../models");

/**
 * "You have video consultation appointment now" popup for the doctor webapp.
 *
 * Off unless APPOINTMENT_POPUP_ENABLED=true. Every 30 seconds it looks for booked
 * appointments whose slot time has come and sends `appointment_due` over Socket.IO to
 * every open webapp tab of that appointment's doctor.
 *
 * An appointment counts as sent only once it reached at least one tab, so a doctor who
 * logs in up to 10 minutes after the slot started still gets the popup.
 */

const EVENT = "appointment_due";
const LOOKAHEAD_MS = 30 * 1000;
const LATE_MS = 10 * 60 * 1000;
const KEEP_SENT_MS = 24 * 60 * 60 * 1000;

const isEnabled = () => process.env.APPOINTMENT_POPUP_ENABLED === "true";

// appointment id -> time it was delivered
const sent = new Map();

const pruneSent = () => {
  const cutoff = Date.now() - KEEP_SENT_MS;
  for (const [id, at] of sent) if (at < cutoff) sent.delete(id);
};

/**
 * Sends the event to every socket of this doctor. Returns how many sockets got it.
 */
const emitToDoctor = (userUuid, data) => {
  if (!global.io || !global.users || !userUuid) return 0;
  let count = 0;
  for (const [socketId, user] of Object.entries(global.users)) {
    if (user?.uuid === userUuid) {
      global.io.to(socketId).emit(EVENT, data);
      count++;
    }
  }
  return count;
};

const checkDueAppointments = async () => {
  const now = Date.now();
  const due = await appointments.findAll({
    attributes: ["id", "userUuid", "visitUuid"],
    where: {
      status: "booked",
      slotJsDate: { [Op.between]: [new Date(now - LATE_MS), new Date(now + LOOKAHEAD_MS)] },
    },
    raw: true,
  });

  for (const a of due) {
    if (sent.has(a.id)) continue;
    const delivered = emitToDoctor(a.userUuid, { appointmentId: a.id, visitUuid: a.visitUuid });
    if (delivered) {
      sent.set(a.id, now);
      console.log(`[appointment-popup] appointment ${a.id} -> doctor ${a.userUuid} (${delivered} tab(s))`);
    }
  }
  pruneSent();
};

let running = false;
const tick = async () => {
  if (running) return; // a slow DB query must not overlap the next run
  running = true;
  try {
    await checkDueAppointments();
  } catch (err) {
    console.error("[appointment-popup] check failed:", err?.message || err);
  } finally {
    running = false;
  }
};

module.exports = function startAppointmentDuePopup() {
  if (!isEnabled()) return;
  cron.schedule("*/30 * * * * *", tick, { scheduled: true });
  console.log("[appointment-popup] enabled");
};

const {
  appointment_schedule: Schedule,
  appointments: Appointment,
  appointment_settings: Setting,
  Sequelize,
} = require("../models");
const Op = Sequelize.Op;

const moment = require("moment");
const axios = require("axios");
const { MESSAGE } = require("../constants/messages");
const { logStream } = require("../logger/index");
const Constant = require("../constants/constant");
const { withDoctorPrefix } = require("../handlers/helper");

module.exports = (function () {
  const DATE_FORMAT = "DD/MM/YYYY";
  const TIME_FORMAT = "LT";
  const FILTER_TIME_DATE_FORMAT = "DD/MM/YYYY HH:mm:ss";

  // Slots are IST-based.
  const APP_UTC_OFFSET = "+05:30";
  // A slot's absolute start time, anchored to IST.
  const slotMoment = (slotDate, slotTime) =>
    moment.utc(`${slotDate} ${slotTime}`, `${DATE_FORMAT} ${TIME_FORMAT}`, true)
      .utcOffset(APP_UTC_OFFSET, true);

  const getFilterDates = (fromDate, toDate) => {
    return [
      moment.utc(`${fromDate} 00:00:00`, FILTER_TIME_DATE_FORMAT).format(),
      moment.utc(`${toDate} 23:59:59`, FILTER_TIME_DATE_FORMAT).format(),
    ];
  };

  const ACCEPTED_DATE_FORMATS = [
    "DD/MM/YYYY",
    "D/M/YYYY",
    "YYYY-MM-DD",
    "YYYY/MM/DD",
    moment.ISO_8601,
  ];
  const stripAstral = (input) =>
    String(input || "")
      .replace(/[\u{10000}-\u{10FFFF}]/gu, "")
      .replace(/\s+/g, " ")
      .trim();

  const normalizeDate = (input) => {
    const m = moment(String(input || ""), ACCEPTED_DATE_FORMATS, true);
    if (!m.isValid()) {
      throw new Error(
        `Invalid date "${input}". Use DD/MM/YYYY or YYYY-MM-DD.`
      );
    }
    return m.format(DATE_FORMAT);
  };

  const getMonthSlots = ({ schedule, days, SLOT_DURATION,SLOT_GAP,SLOT_DURATION_UNIT }) => {
    let dates = [];
    // slotSchedule is a JSON column; with raw:true MySQL/MariaDB may return it
    // as a string (or null), so normalise it to an array first.
    let slotSchedule = schedule.slotSchedule;
    if (typeof slotSchedule === "string") {
      try {
        slotSchedule = JSON.parse(slotSchedule);
      } catch (e) {
        logStream("error", `Invalid slotSchedule JSON for userUuid=${schedule.userUuid}`);
        slotSchedule = [];
      }
    }
    if (!Array.isArray(slotSchedule)) return dates;
    const slots = slotSchedule.filter((s) => s && s.startTime && s.endTime);
    const slotDays = slots
      .map((s) => moment(s.date).get("date"))
      .sort((a, b) => a - b);

    schedule.daysToSchedule = days.filter((d) => {
      const date = moment(d.date, DATE_FORMAT).get("date");
      return slotDays.includes(date);
    });

    schedule.daysToSchedule.forEach((slot) => {
      const slotSchedules = slots.filter(
        (s) => moment(s.date).format(DATE_FORMAT) === slot.normDate
      );
      slotSchedules.forEach((slotSchedule) => {
        if (slotSchedule) {
          const { startTime, endTime } = slotSchedule;
          let now = moment(startTime, TIME_FORMAT);
          let deadline = moment(endTime, TIME_FORMAT);
          while (now.diff(deadline) < 0) {
            if (now > moment(now).hour(8)) {
              dates.push({
                slotDay: slot.day,
                slotDate: slot.normDate,
                slotDuration: SLOT_DURATION,
                slotDurationUnit: SLOT_DURATION_UNIT,
                slotTime: now.format(TIME_FORMAT),
                speciality: schedule.speciality,
                userUuid: schedule.userUuid,
                drName: schedule.drName,
              });
            }
            now.add(SLOT_DURATION + SLOT_GAP,SLOT_DURATION_UNIT);
          }
        }
      });
    });
    return dates;
  };

  const computeOpenSlots = async ({ userUuid, speciality, fromDate, toDate }) => {
    fromDate = normalizeDate(fromDate);
    toDate = normalizeDate(toDate);

    const scheduleWhere = { speciality };
    if (userUuid) scheduleWhere.userUuid = userUuid;

    const schedules = await Schedule.findAll({ where: scheduleWhere, raw: true });
    if (!schedules.length) return [];

    const setting = await Setting.findOne({ where: {}, raw: true });
    const SLOT_DURATION =
      setting && setting.slotDuration ? setting.slotDuration : 30;
    const SLOT_GAP = 5; // added 5 minutes more (10 min +5min breaktime).
    const SLOT_DURATION_UNIT =
      setting && setting.slotDurationUnit ? setting.slotDurationUnit : "minutes";

    const startDate = moment(fromDate, DATE_FORMAT);
    const endDate = moment(toDate, DATE_FORMAT);
    let daysDiff = endDate.diff(startDate, Constant.DAYS);
    if (daysDiff < 0) {
      throw new Error(
        MESSAGE.APPOINTMENT
          .INCORRECT_DATE_RANGE_FROMDATE_SHOULD_BE_GREATER_OR_EQUAL_TO_TODATE_DAY
      );
    }
    daysDiff++;

    const days = Array.from({ length: daysDiff }).map(() => {
      const data = {
        day: startDate.format("dddd"),
        date: startDate.format(DATE_FORMAT),
        normDate: startDate.format(DATE_FORMAT),
      };
      startDate.add(1, Constant.DAYS);
      return data;
    });

    let dates = [];
    schedules.forEach((schedule) => {
      dates = dates.concat(
        getMonthSlots({ schedule, days, SLOT_DURATION,SLOT_GAP, SLOT_DURATION_UNIT })
      );
    });

    const appointmentWhere = {
      speciality,
      slotJsDate: { [Op.between]: getFilterDates(fromDate, toDate) },
      status: Constant.BOOKED,
    };
    if (userUuid) appointmentWhere.userUuid = userUuid;
    const appointments = await Appointment.findAll({
      where: appointmentWhere,
      raw: true,
    });

    // Drop every copy of a booked slot: overlapping or duplicate schedule rows can
    // generate the same doctor/time more than once, and removing just one left it open.
    dates = dates.filter(
      (d) =>
        !appointments.some(
          (apnmt) =>
            d.userUuid === apnmt.userUuid &&
            d.slotTime === apnmt.slotTime &&
            d.slotDate === apnmt.slotDate &&
            d.slotDay === apnmt.slotDay
        )
    );

    const now = moment();
    const openSlots = [];
    dates.forEach((slot) => {
      const seen = openSlots.find(
        (us) =>
          us.userUuid === slot.userUuid &&
          us.slotTime === slot.slotTime &&
          us.slotDate === slot.slotDate
      );
      if (seen) return;
      const slotStart = slotMoment(slot.slotDate, slot.slotTime);
      if (!slotStart.isValid() || slotStart.isSameOrBefore(now)) return;

      openSlots.push({
        ...slot,
        startsAt: slotStart.valueOf(),
        label: `${slotStart.format("ddd D MMM")}, ${slot.slotTime}`,
      });
    });

    openSlots.sort((a, b) => a.startsAt - b.startsAt);
    return openSlots;
  };

  const buildFlowSlots = (dates) =>
    JSON.stringify(
      dates.map((s) => ({
        id: `${s.slotTime}|${s.userUuid}`,
        title: s.slotTime,
        description: withDoctorPrefix(s.drName),
      }))
    );

  this.getUserAppointmentSlots = async ({
    userUuid,
    speciality,
    fromDate,
    toDate,
  }) => {
    logStream("debug", "Turn Appointment Service", "Get User Appointment Slots");
    const openSlots = await computeOpenSlots({
      userUuid,
      speciality,
      fromDate,
      toDate,
    });
    const dates = openSlots.map(({ startsAt, ...s }) => s);
    logStream("debug", "Success", "Get User Appointment Slots");
    return { dates, count: dates.length, flowSlots: buildFlowSlots(dates) };
  };

  const buildCallLink = async (appointment) => {
    //console.log("[buildCallLink] appointment:", appointment);
    const base = (process.env.WEBRTC_API_URL || "").replace(/\/+$/, "");
    if (!base) {
      console.log("[buildCallLink] WEBRTC_API_URL not set — cannot build call link");
      return null;
    }
    if (!appointment.patientId) {
      console.log("[buildCallLink] no patientId on appointment — cannot build call link");
      return null;
    }

    const tail = Number(process.env.TURN_CALL_LINK_OPEN_AFTER_MINUTES) || 120;
    const minsUntilSlot = moment(appointment.slotJsDate).diff(moment(), "minutes");
    const ttlMinutes = Math.max(60, minsUntilSlot + tail);

    const requestBody = {
      visitUuid: appointment.visitUuid,
      roomId: appointment.patientId,
      doctorName: withDoctorPrefix(appointment.drName),
      patientName: appointment.patientName,
      ttlMinutes,
    };
     console.log(`[buildCallLink] POST ${base}/magic-link`, requestBody);

    try {
      const { data } = await axios.post(`${base}/magic-link`, requestBody, { timeout: 15000 });
      console.log("[buildCallLink] response:", data);
      if (!data || !data.success || !data.url) {
        console.log("[buildCallLink] no url in response");
        return null;
      }
      return { url: data.url, magicToken: data.magicToken };
    } catch (err) {
      console.log(
        "[buildCallLink] request failed:",
        err.response?.status,
        err.response ? err.response.data : err.message
      );
      return null;
    }
  };

  this.bookAppointment = async (params = {}) => {
    logStream("debug", "Turn Appointment Service", "Book Appointment");

    let {
      slotDate,
      slotTime,
      slotDay,
      slotDuration,
      slotDurationUnit,
      speciality,
      userUuid,
      drName,
      visitUuid,
      patientId,
      patientName,
      openMrsId,
      locationUuid,
      hwUUID,
    } = params;

    const required = {
      slotDate,
      slotTime,
      speciality,
      userUuid,
      drName,
      visitUuid,
      patientId,
      patientName,
      openMrsId,
      locationUuid,
    };
    for (const [key, value] of Object.entries(required)) {
      if (!value || typeof value !== "string") {
        throw new Error(`Invalid request, ${key} is missing.`);
      }
    }

    slotDate = normalizeDate(slotDate);
    slotDay = moment(slotDate, DATE_FORMAT).format("dddd");
    patientName = stripAstral(patientName) || "Patient";

    const existing = await Appointment.findOne({
      where: { visitUuid, status: Constant.BOOKED },
      raw: true,
    });
    if (existing) {
      const link = await buildCallLink(existing);
      logStream("debug", "Visit already booked — returning existing", "Book Appointment");
      return {
        alreadyBooked: true,
        data: { ...existing, drName: withDoctorPrefix(existing.drName) },
        joinUrl: link ? link.url : null,
        magicToken: link ? link.magicToken : null,
      };
    }

    const openSlots = await computeOpenSlots({
      userUuid,
      speciality,
      fromDate: slotDate,
      toDate: slotDate,
    });
    const stillOpen = openSlots.some(
      (s) =>
        s.userUuid === userUuid &&
        s.slotDate === slotDate &&
        s.slotTime === slotTime
    );
    if (!stillOpen) {
      throw new Error(
        MESSAGE.APPOINTMENT.APPOINTMENT_NOT_AVAILABLE_ITS_ALREADY_BOOKED
      );
    }

    // Check the bookings table directly too, so a doctor never gets two patients in one slot
    // whatever the schedule rows look like.
    const doctorBooked = await Appointment.findOne({
      where: { userUuid, slotDate, slotTime, status: Constant.BOOKED },
      raw: true,
    });
    if (doctorBooked) {
      logStream("error", `Doctor ${userUuid} already booked at ${slotDate} ${slotTime} (appointment ${doctorBooked.id})`);
      throw new Error(
        MESSAGE.APPOINTMENT.ANOTHER_APPOINTMENT_HAS_ALREADY_BEEN_BOOKED_FOR_THIS_TIME_SLOT
      );
    }

    const setting = await Setting.findOne({ where: {}, raw: true });
    const created = await Appointment.create({
      slotDay,
      slotDate,
      slotTime,
      slotDuration:
        Number(slotDuration) ||
        (setting && setting.slotDuration ? setting.slotDuration : 30),
      slotDurationUnit:
        slotDurationUnit ||
        (setting && setting.slotDurationUnit ? setting.slotDurationUnit : "minutes"),
      speciality,
      userUuid,
      drName,
      visitUuid,
      patientId,
      status: Constant.BOOKED,
      openMrsId,
      patientName,
      locationUuid,
      hwUUID: hwUUID || null,
      slotJsDate: slotMoment(slotDate, slotTime).format(),
      createdBy: hwUUID || userUuid,
      type: "appointment",
    });

    const appointment = created.toJSON();
    const link = await buildCallLink(appointment);

    logStream("debug", "Success", "Book Appointment");
    return {
      alreadyBooked: false,
      data: { ...appointment, drName: withDoctorPrefix(appointment.drName) },
      joinUrl: link ? link.url : null,
      magicToken: link ? link.magicToken : null,
    };
  };

  /**
   * Doctor availability for one day, for the admin "Doctor Availability" page.
   * Every doctor scheduled that day (or with a booking that day) with their
   * time ranges, the appointments booked in them and slot counts.
   * @param {string} date - DD/MM/YYYY or YYYY-MM-DD
   * @param {string} [speciality] - Optional speciality filter
   */
  this.getDoctorAvailability = async ({ date, speciality = null }) => {
    logStream("debug", "Turn Appointment Service", "Get Doctor Availability");
    const normDate = normalizeDate(date);
    const day = moment(normDate, DATE_FORMAT);

    const parseJson = (value, fallback) => {
      if (typeof value !== "string") return value == null ? fallback : value;
      try {
        return JSON.parse(value);
      } catch (e) {
        return fallback;
      }
    };
    const toMinutes = (time) => {
      const m = moment(time, TIME_FORMAT);
      return m.isValid() ? m.hours() * 60 + m.minutes() : null;
    };

    const scheduleWhere = { year: day.format("YYYY") };
    if (speciality) scheduleWhere.speciality = speciality;
    const appointmentWhere = { slotDate: normDate, status: Constant.BOOKED };
    if (speciality) appointmentWhere.speciality = speciality;

    const [schedules, appointments, setting] = await Promise.all([
      Schedule.findAll({ where: scheduleWhere, raw: true }),
      Appointment.findAll({
        where: appointmentWhere,
        attributes: [
          "id", "userUuid", "drName", "speciality", "slotDate", "slotTime", "slotJsDate",
          "slotDuration", "slotDurationUnit", "patientName", "openMrsId", "visitUuid",
        ],
        order: [[Constant.SLOT_JS_DATE, "ASC"]],
        raw: true,
      }),
      Setting.findOne({ where: {}, raw: true }),
    ]);

    // Same slot length and gap patients are offered on Turn (see computeOpenSlots).
    const SLOT_DURATION = setting && setting.slotDuration ? setting.slotDuration : 30;
    const SLOT_GAP = 5;
    const SLOT_DURATION_UNIT =
      setting && setting.slotDurationUnit ? setting.slotDurationUnit : "minutes";
    const days = [{ day: day.format("dddd"), date: normDate, normDate }];

    const doctors = new Map();
    const getDoctor = (userUuid, drName, docSpeciality) => {
      if (!doctors.has(userUuid)) {
        doctors.set(userUuid, {
          userUuid,
          drName: withDoctorPrefix(drName),
          speciality: docSpeciality,
          ranges: [],
          slotTimes: new Set(),
          appointments: [],
        });
      }
      return doctors.get(userUuid);
    };

    schedules.forEach((schedule) => {
      const daysOff = parseJson(schedule.daysOff, []);
      if (Array.isArray(daysOff) && daysOff.includes(normDate)) return;

      const slotSchedule = parseJson(schedule.slotSchedule, []);
      if (!Array.isArray(slotSchedule)) return;
      const ranges = slotSchedule.filter(
        (s) => s && s.startTime && s.endTime && s.date &&
          moment(s.date).format(DATE_FORMAT) === normDate
      );
      if (!ranges.length) return;

      const doctor = getDoctor(schedule.userUuid, schedule.drName, schedule.speciality);
      ranges.forEach(({ startTime, endTime }) => {
        const startMinutes = toMinutes(startTime);
        const endMinutes = toMinutes(endTime);
        if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return;
        const duplicate = doctor.ranges.some(
          (r) => r.startMinutes === startMinutes && r.endMinutes === endMinutes
        );
        if (!duplicate) doctor.ranges.push({ startTime, endTime, startMinutes, endMinutes });
      });

      getMonthSlots({ schedule, days, SLOT_DURATION, SLOT_GAP, SLOT_DURATION_UNIT })
        .forEach((slot) => doctor.slotTimes.add(slot.slotTime));
    });

    // A booking whose doctor has no schedule row for the day is still listed.
    appointments.forEach((apnmt) => {
      getDoctor(apnmt.userUuid, apnmt.drName, apnmt.speciality).appointments.push({
        ...apnmt,
        drName: withDoctorPrefix(apnmt.drName),
      });
    });

    const list = [...doctors.values()]
      .map(({ slotTimes, ...doctor }) => {
        doctor.ranges.sort((a, b) => a.startMinutes - b.startMinutes);
        const totalSlots = slotTimes.size;
        const bookedSlots = doctor.appointments.length;
        return {
          ...doctor,
          totalSlots,
          bookedSlots,
          availableSlots: Math.max(totalSlots - bookedSlots, 0),
        };
      })
      .sort((a, b) => {
        const aStart = a.ranges.length ? a.ranges[0].startMinutes : 24 * 60;
        const bStart = b.ranges.length ? b.ranges[0].startMinutes : 24 * 60;
        return aStart - bStart || String(a.drName).localeCompare(String(b.drName));
      });

    const summary = list.reduce(
      (acc, d) => {
        acc.totalSlots += d.totalSlots;
        acc.bookedSlots += d.bookedSlots;
        acc.availableSlots += d.availableSlots;
        return acc;
      },
      { doctors: list.length, totalSlots: 0, bookedSlots: 0, availableSlots: 0 }
    );

    logStream("debug", "Success", "Get Doctor Availability");
    return {
      date: normDate,
      slotDuration: SLOT_DURATION,
      slotDurationUnit: SLOT_DURATION_UNIT,
      summary,
      doctors: list,
    };
  };

  return this;
})();

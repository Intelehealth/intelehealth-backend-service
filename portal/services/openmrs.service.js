const moment = require("moment");
const openMrsDB = require("../handlers/mysql/mysqlOpenMrs");
const { user_settings, appointments: Appointment } = require("../models");
const { axiosInstance } = require("../handlers/helper");
const { QueryTypes } = require("sequelize");
const { getVisitCountV3, getVisitCountForEndedVisits, getVisitCountForReferredVisits } = require("../controllers/queries");
const {
  visit,
  encounter,
  patient_identifier,
  person_name,
  encounter_type,
  encounter_provider,
  person,
  provider,
  location,
  visit_attribute,
  obs,
  Sequelize,
  sequelize,
  concept,
  concept_name,
  person_attribute,
  person_attribute_type,
  visit_attribute_type
} = require("../openmrs_models");
const { MESSAGE } = require("../constants/messages");
const { logStream } = require("../logger/index");
const Constant = require("../constants/constant");
const Op = Sequelize.Op;
const { matchesEffectiveSpeciality } = require("../handlers/namcoRouting");

/**
 * Normalise paging values coming from the query string (always strings).
 * Returns whole numbers, caps limit BEFORE computing the offset so pages stay contiguous.
 */
const toPaging = (page, limit, max = 200, defaultLimit = 25) => {
  let safeLimit = Math.floor(Number(limit));
  if (!Number.isFinite(safeLimit) || safeLimit < 1) safeLimit = defaultLimit;
  if (safeLimit > max) safeLimit = max;
  let safePage = Math.floor(Number(page));
  if (!Number.isFinite(safePage) || safePage < 1) safePage = 1;
  return { page: safePage, limit: safeLimit, offset: safeLimit * (safePage - 1) };
};

module.exports = (function () {
  /**
  * Save OTP to database
  * @param { string } userUuid - User uuid
  * @param { number } otp - OTP
  */
  const saveOTP = async (userUuid, otp) => {
    logStream('debug','Openmrs Service', 'Save Otp');
    let user = await user_settings.findOne({
      where: {
        user_uuid: userUuid,
      },
    });

    if (user) {
      user.otp = otp;
      await user.save();
    } else {
      user = await user_settings.create({
        user_uuid: userUuid,
        otp,
      });
    }
    logStream('debug','Success', 'Save Otp');
    return user;
  };

  /**
  * Send otp
  * @param { string } userName - Username
  * @param { string } phoneNumber - Phone number
  */
  this.sendOtp = async (userName, phoneNumber) => {
    try {
      logStream('debug','Openmrs Service', 'send Otp');
      let query,
        data = "",
        contactData;
      const noPayload = userName || phoneNumber;
      if (!noPayload) {
        logStream("error", 'Invalid Arguments!');     
        throw new Error(
          "userName and phoneNumber both the empty, pass atleast any one."
        );
      }

      if (userName) {
        query = `SELECT username,system_id,uuid,person_id FROM users where username='${userName}' or system_id='${userName}' and retired = 0;`;
        data = await new Promise((resolve, reject) => {
          openMrsDB.query(query, (err, results, fields) => {
            if (err) reject(err);
            resolve(results);
          });
        }).catch((err) => {
          throw err;
        });

        data = data.length && data[0] ? data[0] : null;

        if (!data) {
          logStream("error", 'Invalid username!');     
          throw new Error(MESSAGE.OPENMRS.INVALID_USERNAME);
        }

        await saveOTP(data.uuid, "111111");
      } else if (phoneNumber) {
        query = `SELECT
        pa.value_reference,
        p.name,
        p.person_id,
        pat.provider_attribute_type_id as type_id,
        pat.name as pname
    FROM
        provider p
        LEFT JOIN provider_attribute pa using (provider_id)
        LEFT JOIN provider_attribute_type pat on pa.attribute_type_id = pat.provider_attribute_type_id
    where
        pat.provider_attribute_type_id IN(3,4)
        and pa.value_reference = '${phoneNumber}';`;

        data = await new Promise((resolve, reject) => {
          openMrsDB.query(query, (err, results, fields) => {
            if (err) reject(err);
            resolve(results);
          });
        }).catch((err) => {
          logStream("error", err.message);
          throw err;
        });

        data = data.length && data[0] ? data[0] : null;

        if (!data) {
          throw new Error(MESSAGE.OPENMRS.INVALID_PHONENUMBER);
        }

        const users = await new Promise((resolve, reject) => {
          openMrsDB.query(
            `SELECT username,system_id,uuid,person_id FROM users where person_id='${data.person_id}' and retired = 0;`,
            (err, results, fields) => {
              if (err) reject(err);
              resolve(results);
            }
          );
        }).catch((err) => {
          logStream("error", err.message);
          throw err;
        });

        const user = users.length && users[0] ? users[0] : null;

        if (!user) {
          throw new Error(MESSAGE.OPENMRS.NO_ACTIVE_USED_FOUND_WITH_THE_PASSED_PHONENUMBER);
        }

        await saveOTP(user.uuid, "111111");

        data = { ...data, ...user };
      }
      logStream('debug','Success', 'send Otp');
      return {
        success: true,
        data,
        message: MESSAGE.OPENMRS.OTP_SENT_SUCCESSFULLY,
      };
    } catch (error) {
      logStream("error", error.message);
      return {
        success: false,
        message: error.message,
      };
    }
  };

  /**
  * Reset openmrs password
  * @param { string } userUuid - User uuid
  * @param { number } otp - OTP
  * @param { string } newPassword - New password
  */
  this.resetPassword = async (userUuid, otp, newPassword) => {

    logStream('debug','Openmrs Service', 'Reset Password');
    const url = `/openmrs/ws/rest/v1/password/${userUuid}`;

    let userSetting = await user_settings.findOne({
      where: {
        user_uuid: userUuid,
      },
    });

    if (!userSetting || !userSetting.otp) {
      throw new Error(MESSAGE.OPENMRS.REQUEST_OTP_FIRST);
    }

    const otpUpdatedAtDifference = moment(userSetting.updatedAt).diff(
      moment(),
      "minutes"
    );

    if (otpUpdatedAtDifference > 5) {
      userSetting.otp = "";
      await userSetting.save();

      throw new Error(MESSAGE.OPENMRS.OTP_EXPIRED_REQUEST_A_NEW_OTP);
    }

    if (userSetting.otp !== otp) {
      logStream("error","")
      throw new Error(MESSAGE.OPENMRS.INVALID_OTP);
    }

    const payload = {
      newPassword,
    };

    const data = await axiosInstance.post(url, payload).catch((err) => {
    });
    logStream('debug','Openmrs Service', 'Reset Password');
    return {
      success: true,
      data,
      message: MESSAGE.OPENMRS.PASSWORD_RESET_SUCCESSFULLY,
    };
  };

  /**
  * Get visits
  * @param { string } type - Visit type
  * @param { string } speciality - Doctor speciality
  * @param { boolean } [isFollowUp] - True when matching against the Follow-Up queue specifically
  */
  this.getVisits = async (type, speciality, isFollowUp = false) => {
    logStream('debug','Openmrs Service', 'Get Visits');
    if (!type) {
      return [];
    } else {
      let visits = [];
      if(process.env.VIDEO_CONSULATION_TYPE === 'true') {        
        const visitType = await sequelize.query(
          `select
            visit_type_id from visit_type 
            where name = 'Video consultation' 
          `, {
            type: QueryTypes.SELECT,
          });
          
        const visitTypeId = visitType[0]['visit_type_id'];
        visits = await sequelize.query(getVisitCountV3(visitTypeId), {
          type: QueryTypes.SELECT,
        });
      } else {
        if(type === "Ended Visit") {
          visits = await sequelize.query(getVisitCountForEndedVisits(), {
            type: QueryTypes.SELECT,
          });
        } else {
           visits = await sequelize.query(getVisitCountV3(), {
            type: QueryTypes.SELECT,
          });
        }
      }
      let appointmentVisitIds = [];
      if(type === "Awaiting Consult"){
        const data = await Appointment.findAll({
          attributes: [Constant.VISIT_UUID],
          where: {
            speciality: speciality,
            status: Constant.BOOKED,
          },
          raw: true,
        });
        appointmentVisitIds = data.map(i=>i.visitUuid);
      }
      // Turn ends a visit right after its prescription is shared, which makes its status
      // "Ended Visit" instead of "Completed Visit". Follow-up visits on Turn therefore count
      // both, so they still reach the follow-up list and the 9:50 WhatsApp reminder.
      const statuses = isFollowUp && process.env.IS_TURN_SERVER === 'true'
        ? [type, Constant.VISIT_TYPES.ENDED]
        : [type];
      return Array.isArray(visits)
        ? visits.filter((v) => statuses.includes(v?.Status) && matchesEffectiveSpeciality(v, speciality, isFollowUp) && !appointmentVisitIds.includes(v.uuid)).map((v) => v?.visit_id)
        : [];
    }
  };
  
  /**
   * Encounter type
   * 1 - ADULTINITIAL
   * 6 - Vitals
   * 9 - Visit Note
   * 12 - Patient Exit Survey
   * 14 - Visit Complete
   * 15 - Flagged
   */
  /**
  * Get visits by type
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  * @param { string } type - Visit type
  */
  this.getVisitsByType = async (
    speciality,
    page = 1,
    limit = 25,
    type,
    countOnly = false
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Visits By Type');
      // Query-string values arrive as strings; Sequelize would emit LIMIT '25' (SQL syntax error).
      const paging = toPaging(page, limit);
      limit = paging.limit;
      const offset = paging.offset;
      let visits = [];
      const resp = {};

      const obsCondition = {
        model: obs,
        as: "obs",
        attributes: ["value_text", "concept_id", "value_numeric"],
        where: { voided: 0 },
        required: false,
      }
      const {IN_PROGRESS,FOLLOW_UP} = Constant.VISIT_TYPES;
      if(![IN_PROGRESS,FOLLOW_UP].includes(type)){
         obsCondition.where.concept_id = 163212;
      }
      const isFollowUpRequest = type === 'Follow-Up';
      if(isFollowUpRequest){
        obsCondition.where = {
          concept_id: 163345,
          value_text: { [Op.ne]: "No" },
          voided: 0,
        };
        obsCondition.required = true;
        type = "Completed Visit";
      }
      const visitIds = await this.getVisits(type, speciality, isFollowUpRequest);

      if (!countOnly) {
        visits = await visit.findAll({
          where: {
            visit_id: { [Op.in]: visitIds },
            voided: 0,
          },
          attributes: ["uuid", "date_stopped", "date_created"],
          include: [
            {
              model: encounter,
              as: "encounters",
              attributes: ["encounter_datetime"],
              include: [
                obsCondition,
                {
                  model: encounter_type,
                  as: "type",
                  attributes: ["name"],
                },
              ],
              where: {
                voided: 0,
              }
            },
            {
              model: patient_identifier,
              as: "patient",
              attributes: ["identifier"],
            },
            {
              model: person_name,
              as: "patient_name",
              attributes: ["given_name", "family_name", "middle_name"],
            },
            {
              model: person,
              as: "person",
              attributes: ["uuid", "gender", "birthdate"],
            },
            {
              model: location,
              as: "location",
              attributes: ["name"],
            },
          ],
          order: [["visit_id", "DESC"]],
          limit,
          offset,
        });
        resp.currentCount = visits.length;
        resp.visits = visits;
      }
      resp.totalCount = visitIds.length;

      return resp;
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get priority visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  */
  this._getPriorityVisits = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Priority Visits');
      return await getVisitsByType(
        speciality,
        page,
        limit,
        "Priority",
        countOnly);
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get awaiting visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  */
  this._getAwaitingVisits = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Awaiting Visits');
      return await getVisitsByType(
        speciality,
        page,
        limit,
        "Awaiting Consult",
        countOnly
      );
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get inprogress visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  */
  this._getInProgressVisits = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get In Progress Visits');
      return await getVisitsByType(
        speciality,
        page,
        limit,
        "Visit In Progress",
        countOnly
      );
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get completed visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  */
  this._getCompletedVisits = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Completed Visits');
      return await getVisitsByType(
        speciality,
        page,
        limit,
        "Completed Visit",
        countOnly
      );
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

/**
 * Get follow-up visits
 * @param { string } speciality - Doctor speciality
 * @param { number } page - Page number
 * @param { number } limit - Limit
 */
this._getFollowUpVisits = async (
  speciality,
  page = 1,
  limit = 25,
  countOnly
) => {
  try {
    logStream('debug', 'Openmrs Service', 'Get Follow-Up Visits');
    return await getVisitsByType(
      speciality,
      page,
      limit,
      "Follow-Up",
      countOnly
    );
  } catch (error) {
    logStream("error", error.message);
    throw error;
  }
};

  /**
  * Get ended visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  */
  this._getEndedVisits = async (
    speciality,
    page = 1,
    limit = 25
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Ended Visits');
      return await getVisitsByType(
        speciality,
        page,
        limit,
        "Ended Visit"
      );
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get referred visit ids for a doctor's speciality
  * @param { string } speciality - Doctor speciality
  */
  this.getReferredVisitIds = async (speciality) => {
    const visits = await sequelize.query(getVisitCountForReferredVisits(), {
      type: QueryTypes.SELECT,
    });
    return Array.isArray(visits)
      ? visits.filter((v) => v?.speciality == speciality).map((v) => v?.visit_id)
      : [];
  };

  /**
  * Get referred visits (hydrated) for a doctor's speciality, paginated
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  * @param { boolean } countOnly - Whether to return only the total count
  */
  this.getReferredVisitsData = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly = false
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Referred Visits Data');
      const paging = toPaging(page, limit);
      limit = paging.limit;
      const offset = paging.offset;
      let visits = [];
      const resp = {};

      const visitIds = await this.getReferredVisitIds(speciality);

      if (!countOnly) {
        visits = await visit.findAll({
          where: {
            visit_id: { [Op.in]: visitIds },
            voided: 0,
          },
          attributes: ["uuid", "date_stopped", "date_created"],
          include: [
            {
              model: encounter,
              as: "encounters",
              attributes: ["encounter_datetime"],
              include: [
                {
                  model: obs,
                  as: "obs",
                  attributes: ["value_text", "concept_id", "value_numeric"],
                  where: { voided: 0, concept_id: 163212 },
                  required: false,
                },
                {
                  model: encounter_type,
                  as: "type",
                  attributes: ["name"],
                },
              ],
              where: {
                voided: 0,
              }
            },
            {
              model: patient_identifier,
              as: "patient",
              attributes: ["identifier"],
            },
            {
              model: person_name,
              as: "patient_name",
              attributes: ["given_name", "family_name", "middle_name"],
            },
            {
              model: person,
              as: "person",
              attributes: ["uuid", "gender", "birthdate"],
            },
            {
              model: location,
              as: "location",
              attributes: ["name"],
            },
            {
              model: visit_attribute,
              as: "attributes",
              attributes: ["value_reference"],
              where: { voided: 0 },
              required: false,
              include: [
                {
                  model: visit_attribute_type,
                  as: "attribute_type",
                  attributes: ["name"],
                },
              ],
            },
          ],
          order: [["visit_id", "DESC"]],
          limit,
          offset,
        });
        resp.currentCount = visits.length;
        resp.visits = visits;
      }
      resp.totalCount = visitIds.length;

      return resp;
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
  * Get referred visits
  * @param { string } speciality - Doctor speciality
  * @param { number } page - Page number
  * @param { number } limit - Limit
  * @param { boolean } countOnly - Whether to return only the total count
  */
  this._getReferredVisits = async (
    speciality,
    page = 1,
    limit = 25,
    countOnly
  ) => {
    try {
      logStream('debug','Openmrs Service', 'Get Referred Visits');
      return await this.getReferredVisitsData(speciality, page, limit, countOnly);
    } catch (error) {
      logStream("error", error.message);
      throw error;
    }
  };

  /**
   * Get doctor document
   * @param { string } userUuid - User uuid
   */
  this.getObsValue = async (obsUuid) => {
    const url = `/openmrs/ws/rest/v1/obs/${obsUuid}/value`;
    const data = await axiosInstance.get(url, { responseType: 'arraybuffer' }).catch((err) => {
      return null;
    });

    if (!data) {
      return {
        success: false,
        message: MESSAGE.COMMON.INVALID_LINK
      };
    }

    return {
      success: true,
      data: data?.data
    };
  };
  
  return this;
})();

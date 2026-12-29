const openMrsDB = require("../handlers/mysql/mysqlOpenMrs");
const axios = require("axios");
const { user_settings } = require("../models");
const { axiosInstance } = require("../handlers/helper");
const functions = require("../handlers/functions");
const moment = require("moment");
const otpGenerator = require("otp-generator");
const fs = require("fs");
const crypto = require("crypto");
const { MESSAGE } = require("../constants/messages");
const Constant = require("../constants/constant");

// Time (in seconds) for which an OTP stays valid, for every OTP purpose
const OTP_VALIDITY_SECONDS = 180;
// Time (in seconds) the user has to set a new password after verifying the forgot-password OTP
const RESET_TOKEN_VALIDITY_SECONDS = 600;
// Stored in user_settings.otp in place of the OTP once it is verified, so it can never match a typed OTP
const RESET_TOKEN_PREFIX = "RESET:";

module.exports = (function () {
  /**
     * Save otp to database
     * @param { string } userUuid - User uuid
     * @param { string } otp - OTP
     * @param { string } otpFor - otp for
     */
  const saveOtp = async function (userUuid, otp, otpFor) {
    let user = await user_settings.findOne({
      where: { user_uuid: userUuid }
    });

    if (user) {
      user.otp = otp;
      user.otpFor = otpFor;
      await user.save();
    } else {
      user = await user_settings.create({
        user_uuid: userUuid,
        otp,
        otpFor
      });
    }
    return user;
  };

  /**
     * Check whether a stored otp is still inside its validity window
     * @param { object } user - user_settings row holding the otp
     */
  const isOtpValid = function (user) {
    return moment().diff(moment(user.updatedAt), "seconds") < OTP_VALIDITY_SECONDS;
  };

  /**
     * Spend an otp so it cannot be used again. The row (and its otpFor) is kept.
     * @param { object } user - user_settings row holding the otp
     */
  const clearOtp = async function (user) {
    user.otp = null;
    await user.save();
  };

  /**
     * Hash a reset token the way it is stored in user_settings.otp
     * @param { string } resetToken - Reset token given to the user
     */
  const hashResetToken = function (resetToken) {
    return RESET_TOKEN_PREFIX + crypto.createHash("sha256").update(resetToken).digest("hex");
  };

  /**
     * Request an otp from 2factor
     * @param { string } phoneNumber - Phone number with country code
     */
  const getOtpFrom2Factor = async function (phoneNumber) {
    return axios.get(
      `https://2factor.in/API/V1/${process.env.APIKEY_2FACTOR}/SMS/${phoneNumber}/AUTOGEN2`
    );
  };

  /**
     * Send email containing otp
     * @param { string } email - Email of the provider
     * @param { string } subject - Subject for email
     * @param { string } otp - OTP
     */
  const sendEmailOtp = async function (email, subject, otp, message) {
    const otpTemplate = fs
      .readFileSync("./common/emailtemplates/otpTemplate.html", "utf8")
      .toString();

    const replacedTemplate = otpTemplate
      .replace("$otpFor", subject)
      .replace("$otp", otp)
      .replace("$message", message);

    return await functions.sendEmail(
      email,
      subject,
      replacedTemplate
    ).catch((error) => { throw error });
  };

  const sendEmailSuccess = async function (email, subject) {
    const emailTemplate = fs
      .readFileSync("./common/emailtemplates/emailTemplate.html", "utf8")
      .toString();

    return await functions.sendEmail(
      email,
      subject,
      emailTemplate
    ).catch((error) => { throw error });
  };

  /**
     * Send Email containing provider username
     * @param { string } email - Email of the provider
     * @param { string } subject - Subject for the email
     * @param { string } username - Username of the provider
     */
  const sendEmailUsername = async function (email, subject, username) {
    const otpTemplate = fs
      .readFileSync("./common/emailtemplates/usernameTemplate.html", "utf8")
      .toString();

    const replacedTemplate = otpTemplate
      .replace("$username", username);

    return await functions.sendEmail(
      email,
      subject,
      replacedTemplate
    ).catch((error) => { throw error });
  };

  /**
     * Get user data
     * @param { string } phonenumber - Phone number of the provider
     * @param { string } email - Email of the provider
     * @param { string } username - Username of the provider
     * @param { string } dataFor - Data for which operation like username, password or verification.
     */
  const getUserData = async function (phoneNumber, email, username, dataFor) {
    let query, replacements;
    switch (dataFor) {
      case "username":
        query = `SELECT pa.value_reference AS attributeValue, pat.name AS attributeTypeName, p.provider_id, p.person_id, u.username, u.uuid FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pa.attribute_type_id = pat.provider_attribute_type_id LEFT JOIN provider p ON p.provider_id = pa.provider_id LEFT JOIN users u ON u.person_id = p.person_id WHERE (pat.name = 'emailId' OR pat.name = 'phoneNumber') AND pa.value_reference = ? AND p.retired = 0 AND u.retired = 0 AND pa.voided = false`;
        replacements = [String(phoneNumber || email)];
        break;

      case "password":
        if (username) {
          query = `SELECT u.username, u.system_id, u.uuid AS userUuid, p.uuid AS providerUuid, u.person_id, p.provider_id FROM users u LEFT JOIN provider p ON p.person_id = u.person_id WHERE (u.username = ? OR u.system_id = ?) AND p.retired = 0 AND u.retired = 0;`;
          replacements = [String(username), String(username)];
        } else if (phoneNumber || email) {
          query = `SELECT u.username, u.system_id, u.uuid AS userUuid, p.uuid AS providerUuid, u.person_id, p.provider_id FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pa.attribute_type_id = pat.provider_attribute_type_id LEFT JOIN provider p ON p.provider_id = pa.provider_id LEFT JOIN users u ON u.person_id = p.person_id WHERE (pat.name = 'emailId' OR pat.name = 'phoneNumber') AND pa.value_reference = ? AND p.retired = 0 AND u.retired = 0 AND pa.voided = false`;
          replacements = [String(phoneNumber || email)];
        }
        break;

      case "verification":
        query = `SELECT pa.value_reference AS attributeValue, pat.name AS attributeTypeName, p.provider_id, p.person_id, u.username, u.uuid FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pa.attribute_type_id = pat.provider_attribute_type_id LEFT JOIN provider p ON p.provider_id = pa.provider_id LEFT JOIN users u ON u.person_id = p.person_id WHERE (pat.name = 'emailId' OR pat.name = 'phoneNumber') AND pa.value_reference = ? AND (u.username = ? OR u.system_id = ?) AND p.retired = 0 AND u.retired = 0 AND pa.voided = false`;
        replacements = [String(phoneNumber || email), String(username), String(username)];
        break;

      default:
        break;
    }

    if (!query) return [];

    const data = await new Promise((resolve, reject) => {
      openMrsDB.query(query, replacements, (err, results, fields) => {
        if (err) reject(err);
        resolve(results);
      });
    }).catch((err) => {
      throw err;
    });

    return data;
  };

  /**
     * Get phoneNumber, email and countryCode attributes of a provider
     * @param { number } providerId - Provider id
     */
  const getProviderContactAttributes = async function (providerId) {
    return new Promise((resolve, reject) => {
      openMrsDB.query(
        `SELECT pa.value_reference AS attributeValue, pat.name AS attributeTypeName FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pat.provider_attribute_type_id = pa.attribute_type_id WHERE pa.provider_id = ? AND (pat.name = 'emailId' OR pat.name = 'phoneNumber' OR pat.name = 'countryCode') AND pa.voided = false`,
        [providerId],
        (err, results, fields) => {
          if (err) reject(err);
          resolve(results);
        }
      );
    });
  };

  /**
     * Send otp
     * @param { string } email - Email of the provider
     * @param { string } phonenumber - Phone number of the provider
     * @param { string } countryCode - Country code of the phone number
     * @param { string } username - Username of the provider
     * @param { string } otpFor - Verification for
     */
  const requestOtp = async function (email, phoneNumber, countryCode, username, otpFor) {
    try {
      let attributes;
      if (![Constant.USERNAME, Constant.PASSWORD, Constant.VERIFICATION].includes(otpFor)) {
        return {
          code: 400,
          success: false,
          message: MESSAGE.COMMON.BAD_REQUEST,
          data: null
        }
      }

      let message = 'If you have not initiated this request, please contact your admin.';
      if(Constant.USERNAME == otpFor) message = 'If the username retrieval has not been initiated by you, please contact your admin immediately';
      if(Constant.PASSWORD == otpFor) message = 'If the password reset has not been initiated by you, please contact your admin immediately';
      if(Constant.VERIFICATION == otpFor) message = 'If the user verification has not been initiated by you, please contact your admin immediately';

      const data = await getUserData(phoneNumber, email, username, otpFor);
      if (data.length) {
        if (otpFor === Constant.USERNAME || otpFor === Constant.VERIFICATION) {
          for (const element of data) {
            if (element.attributeTypeName == Constant.PHONE_NUMBER) {
              // Make send OTP request
              const otp = await getOtpFrom2Factor(`+${countryCode}${phoneNumber}`).catch(error => {
                throw new Error(error.message);
              });
              if (otp) {
                // Save OTP in database for verification
                await saveOtp(element.uuid, otp.data.OTP, otpFor === Constant.USERNAME ? "U" : "A");
              }
            }

            if (element.attributeTypeName == Constant.EMAIL_ID) {
              // Send email here
              const randomOtp = otpGenerator.generate(6, { lowerCaseAlphabets: false, upperCaseAlphabets: false, specialChars: false });
              const mail = await sendEmailOtp(email, otpFor === Constant.USERNAME ? MESSAGE.AUTH.VERIFICATION_CODE_FOR_FORGOT_USERNAME : MESSAGE.AUTH.VERIFICATION_CODE_FOR_SIGN_IN, randomOtp, message);
              if (mail.messageId) {
                // Save OTP in database for verification
                await saveOtp(element.uuid, randomOtp, otpFor === Constant.USERNAME ? "U" : "A");
              }
            }
          }
          return {
            code: 200,
            success: true,
            message: MESSAGE.AUTH.OTP_SENT_SUCCESSFULLY,
            data: {
              expiresInSeconds: OTP_VALIDITY_SECONDS
            }
          };
        } else {
          // Get phoneNumber and email of the user
          attributes = await getProviderContactAttributes(data[0].provider_id);

          if (attributes.length) {
            for (const element of attributes) {
              if (element.attributeTypeName == Constant.PHONE_NUMBER) {
                phoneNumber = element.attributeValue
              }
              if (element.attributeTypeName == Constant.COUNTRY_CODE) {
                countryCode = element.attributeValue
              }
              if (element.attributeTypeName == Constant.EMAIL_ID) {
                email = element.attributeValue
              }
            }

            // If phoneNumber and countryCode exists
            if (phoneNumber && countryCode) {
              // Make request
              const otp = await getOtpFrom2Factor(`+${countryCode}${phoneNumber}`).catch(error => {
                throw new Error(error.message);
              });
              if (otp && otp.data && otp.data.OTP) {
                // Save OTP in database for verification
                await saveOtp(data[0].userUuid, otp.data.OTP, "P");
                if (email) {
                  await sendEmailOtp(email, MESSAGE.AUTH.VERIFICATION_CODE_FOR_FORGOT_PASSWORD, otp.data.OTP, message);  
                }
              } else {
                // 2factor did not return an OTP, so nothing was sent
                return {
                  code: 200,
                  success: false,
                  message: MESSAGE.AUTH.OTP_NOT_SENT,
                  data: null
                }
              }
            } else if (email) {
              const randomOtp = otpGenerator.generate(6, { lowerCaseAlphabets: false, upperCaseAlphabets: false, specialChars: false });
              // Save OTP before emailing it, so a code that cannot be verified is never sent
              await saveOtp(data[0].userUuid, randomOtp, "P");
              await sendEmailOtp(email, MESSAGE.AUTH.VERIFICATION_CODE_FOR_FORGOT_PASSWORD, randomOtp, message);
            } else {
              // Neither a phone number with country code nor an email: nothing can be sent
              return {
                code: 200,
                success: false,
                message: MESSAGE.AUTH.NO_PHONENUMBER_EMAIL_UPDATED_FOR_THIS_USERNAME,
                data: null
              };
            }

            return {
              code: 200,
              success: true,
              message: MESSAGE.AUTH.OTP_SENT_SUCCESSFULLY,
              data: {
                expiresInSeconds: OTP_VALIDITY_SECONDS
              }
            }
          } else {
            return {
              code: 200,
              success: false,
              message: MESSAGE.AUTH.NO_PHONENUMBER_EMAIL_UPDATED_FOR_THIS_USERNAME,
              data: null
            }
          }
        }
      } else {
        return {
          code: 200,
          success: false,
          message: MESSAGE.AUTH.NO_USER_EXISTS_WITH_THIS_PHONE_NUMBER_EMAIL_USERNAME,
          data: null
        }
      }
    } catch (error) {
      if (error.code === null || error.code === undefined) {
        error.code = 500;
      }
      return { code: error.code, success: false, data: error.data, message: error.message };
    }
  };

  /**
     * Verify otp
     * @param { string } email - Email of the provider
     * @param { string } phonenumber - Phone number of the provider
     * @param { string } username - Username of the provider
     * @param { string } verifyFor - Verification for
     * @param { string } otp - OTP
     */
  const verifyOtp = async function (email, phoneNumber, username, verifyFor, otp, countryCode = 91) {
    try {
      let user, index;

      if (![Constant.USERNAME, Constant.PASSWORD, Constant.VERIFICATION].includes(verifyFor) || typeof otp !== "string" || !otp) {
        return {
          code: 400,
          success: false,
          message: MESSAGE.COMMON.BAD_REQUEST,
          data: null
        }
      }

      const data = await getUserData(phoneNumber, email, username, verifyFor);

      if (data.length) {
        switch (verifyFor) {
          case Constant.USERNAME:
            for (let i = 0; i < data.length; i++) {
              user = await user_settings.findOne({
                where: {
                  user_uuid: data[i].uuid,
                  otp: otp,
                  otpFor: 'U'
                },
              });
              if (user) {
                index = i;
                break;
              }
            }

            if (user) {
              if (isOtpValid(user)) {
                //TODO: Code for send otp to phone number.
                if (phoneNumber) {
                  const body = new URLSearchParams();
                  body.append('module', 'TRANS_SMS');
                  body.append('apikey', process.env.APIKEY_2FACTOR);
                  body.append('to', `+${countryCode}${phoneNumber}`);
                  body.append('from', 'TIFDOC');
                  body.append('msg', `Welcome to Intelehealth. Please use the username ${data[index].username} to sign in at Intelehealth.`);
                  const otp = await axios.post(`https://2factor.in/API/R1/`, body, {
                      headers: { 
                        "Content-Type": "application/x-www-form-urlencoded"
                      }
                  }).catch(error => {
                      throw new Error(error.message);
                  });
                  // if (otp) {

                  // }
                }

                if (email) {
                  await sendEmailUsername(email, MESSAGE.AUTH.YOUR_ACCOUNT_CREDENTIALS_AT_INTELEHEALTH, data[index].username);
                }
                await clearOtp(user);
                return {
                  code: 200,
                  success: true,
                  message: MESSAGE.AUTH.OTP_VERIFIED_SUCCESSFULLY,
                  data: null
                };
              } else {
                return {
                  code: 200,
                  success: false,
                  message: MESSAGE.AUTH.OTP_EXPIRED,
                  data: { reason: Constant.OTP_REASON.EXPIRED }
                };
              }
            } else {
              return {
                code: 200,
                success: false,
                message: MESSAGE.AUTH.OTP_INCORRECT,
                data: { reason: Constant.OTP_REASON.INCORRECT }
              };
            }

          case Constant.PASSWORD:
            user = await user_settings.findOne({
              where: {
                user_uuid: data[0].userUuid,
                otp: otp,
                otpFor: 'P'
              },
            });
            if (user) {
              if (isOtpValid(user)) {
                // Swap the OTP for a one-time reset token. resetPassword only accepts this token.
                const resetToken = crypto.randomBytes(32).toString("hex");
                user.otp = hashResetToken(resetToken);
                await user.save();
                return {
                  code: 200,
                  success: true,
                  message: MESSAGE.AUTH.OTP_VERIFIED_SUCCESSFULLY,
                  data: {
                    userUuid: data[0].userUuid,
                    providerUuid: data[0].providerUuid,
                    resetToken
                  }
                };
              } else {
                return {
                  code: 200,
                  success: false,
                  message: MESSAGE.AUTH.OTP_EXPIRED,
                  data: { reason: Constant.OTP_REASON.EXPIRED }
                };
              }
            } else {
              return {
                code: 200,
                success: false,
                message: MESSAGE.AUTH.OTP_INCORRECT,
                data: { reason: Constant.OTP_REASON.INCORRECT }
              };
            }

          case Constant.VERIFICATION:
            for (const element of data) {
              user = await user_settings.findOne({
                where: {
                  user_uuid: element.uuid,
                  otp: otp,
                  otpFor: 'A'
                },
              });
              if (user) {
                break;
              }
            }

            if (user) {
              if (isOtpValid(user)) {
                await clearOtp(user);
                return {
                  code: 200,
                  success: true,
                  message: MESSAGE.AUTH.OTP_VERIFIED_SUCCESSFULLY,
                  data: null
                };
              } else {
                return {
                  code: 200,
                  success: false,
                  message: MESSAGE.AUTH.OTP_EXPIRED,
                  data: { reason: Constant.OTP_REASON.EXPIRED }
                };
              }
            } else {
              return {
                code: 200,
                success: false,
                message: MESSAGE.AUTH.OTP_INCORRECT,
                data: { reason: Constant.OTP_REASON.INCORRECT }
              };
            }

          default:
            break;
        }
      } else {
        return {
          code: 200,
          success: false,
          message: MESSAGE.AUTH.NO_USER_EXISTS_WITH_THIS_PHONE_NUMBER_EMAIL_USERNAME,
          data: null
        }
      }
    } catch (error) {
      if (error.code === null || error.code === undefined) {
        error.code = 500;
      }
      return { code: error.code, success: false, data: error.data, message: error.message };
    }
  };

  /**
     * Reset openmrs password
     * @param { string } userUuid - User uuid
     * @param { string } resetToken - Token returned by verifyOtp for forgot password
     * @param { string } newPassword - New password
     */
  const resetPassword = async function (userUuid, resetToken, newPassword) {
    try {
      if (typeof resetToken !== "string" || !resetToken) {
        return {
          code: 401,
          success: false,
          message: MESSAGE.AUTH.OTP_EXPIRED,
          data: { reason: Constant.OTP_REASON.EXPIRED }
        };
      }

      const user = await user_settings.findOne({
        where: {
          user_uuid: String(userUuid),
          otpFor: "P",
          otp: hashResetToken(resetToken),
        },
      });

      if (!user || moment().diff(moment(user.updatedAt), "seconds") >= RESET_TOKEN_VALIDITY_SECONDS) {
        return {
          code: 401,
          success: false,
          message: MESSAGE.AUTH.OTP_EXPIRED,
          data: { reason: Constant.OTP_REASON.EXPIRED }
        };
      }

      // Spend the token before changing the password, so it works only once
      await clearOtp(user);

      const url = `/openmrs/ws/rest/v1/password/${encodeURIComponent(user.user_uuid)}`;
      await axiosInstance.post(url, { newPassword }).catch((err) => {
        throw err;
      });

      const person = await new Promise((resolve, reject) => {
        openMrsDB.query(
          `SELECT p.provider_id FROM users u LEFT JOIN provider p ON p.person_id = u.person_id WHERE u.uuid = ? AND p.retired = 0 AND u.retired = 0;`,
          [user.user_uuid],
          (err, results, fields) => {
            if (err) reject(err);
            resolve(results);
          }
        );
      });

      // Let the user know their password was changed
      if (person.length) {
        const attributes = await getProviderContactAttributes(person[0].provider_id);
        const emailAttribute = attributes.find((element) => element.attributeTypeName == Constant.EMAIL_ID);
        if (emailAttribute) {
          await sendEmailSuccess(emailAttribute.attributeValue, MESSAGE.AUTH.PASSWORD_RESET_SUCCESSFUL);
        }
      }

      return {
        code: 200,
        success: true,
        message: MESSAGE.AUTH.PASSWORD_RESET_SUCCESSFUL,
        data: null,
      };
    } catch (error) {
      if (error.code === null || error.code === undefined || error.code === 'ERR_BAD_REQUEST') {
        error.code = error.code === 'ERR_BAD_REQUEST' ? 400 : 500;
      }
      return {
        code: error.code,
        success: false,
        data: error.data,
        message: error.message,
      };
    }
  };

  /**
  * Check if provider attribute value already exits or not
  * @param { string } attributeType - Provider attribute type
  * @param { string } attributeValue - Attribute value
  * @param { string } providerUuid - Provider uuid
  */
  const checkProviderAttribute = async function (
    attributeType,
    attributeValue,
    providerUuid
  ) {
    try {
      let provider_condition = "";
      const replacements = [String(attributeType), String(attributeValue)];
      if(providerUuid) {
        provider_condition = `AND p.uuid != ?`;
        replacements.push(String(providerUuid));
      }
      let query = `SELECT pa.value_reference AS attributeValue, pat.name AS attributeTypeName, p.provider_id, p.person_id FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pa.attribute_type_id = pat.provider_attribute_type_id LEFT JOIN provider p ON p.provider_id = pa.provider_id WHERE pat.name = ? AND pa.value_reference = ? AND p.retired = 0 AND pa.voided = false ${provider_condition}`;
      let data = await new Promise((resolve, reject) => {
        openMrsDB.query(query, replacements, (err, results, fields) => {
          if (err) reject(err);
          resolve(results);
        });
      }).catch((err) => {
        throw err;
      });

      if (data.length) {
        return {
          code: 200,
          success: true,
          message: `${attributeType.toUpperCase()} already exists!`,
          data: false,
        };
      } else {
        return {
          code: 200,
          success: true,
          message: `${attributeType.toUpperCase()} does not exist!`,
          data: true,
        };
      }
    } catch (error) {
      if (error.code === null || error.code === undefined) {
        error.code = 500;
      }
      return {
        code: error.code,
        success: false,
        data: error.data,
        message: error.message,
      };
    }
  };

  return {
    saveOtp,
    requestOtp,
    verifyOtp,
    resetPassword,
    checkProviderAttribute
  };
})();

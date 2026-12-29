const { _getUserByUuid } = require("../services/openmrs.service");
const { logStream } = require("../logger/index");

const ADMIN_ROLE = "organizational: system administrator";

/**
 * Check if the logged in user is an OpenMRS system administrator.
 * The JWT only carries { sessionId, userId, name }, so roles are read from OpenMRS.
 * @param {*} req
 */
const isSystemAdmin = async (req) => {
  const userId = req.user?.data?.userId;
  if (!userId) return false;
  const user = await _getUserByUuid(userId);
  return (user?.roles || []).some(
    (role) => String(role?.display || role?.name || "").toLowerCase() === ADMIN_ROLE
  );
};

/**
 * Allow the route only for system administrators
 */
const isAdmin = async (req, res, next) => {
  try {
    if (!(await isSystemAdmin(req))) {
      return res.status(403).json({ success: false, message: "Admin access required" });
    }
    next();
  } catch (err) {
    logStream("error", err.message, "IsAdmin");
    return res.status(500).json({ success: false, message: "Could not verify admin access" });
  }
};

/**
 * Allow the route for system administrators, or for a user acting on their own uuid
 * @param { string } param - name of the route param that holds the user uuid
 */
const isAdminOrSelf = (param) => async (req, res, next) => {
  try {
    const userId = req.user?.data?.userId;
    if (userId && userId === req.params[param]) return next();
    return isAdmin(req, res, next);
  } catch (err) {
    logStream("error", err.message, "IsAdmin");
    return res.status(500).json({ success: false, message: "Could not verify admin access" });
  }
};

module.exports = { isAdmin, isAdminOrSelf };

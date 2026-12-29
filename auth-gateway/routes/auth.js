var express = require("express");

const {
  login,
  createUser,
  validateUser,
  getUsers,
  getUser,
  updateUser,
  deleteUser,
  resetPassword,
  getProvider,
  setProvider
} = require("../controller/auth.controller");
const authMiddleware = require("../handlers/auth");
const { isAdmin, isAdminOrSelf } = require("../middleware/is-admin");
const {
  resetPassswordSchema,
  resetPassswordParamSchema,
  createUserSchema,
  validateUserSchema,
  deleteUserParamSchema,
  loginSchema,
  updateUserParamSchema,
  updateUserSchema,
  getUserParamSchema,
  getProviderParamSchema
} = require("../validator/auth.validator");
const { validate, validateParams } = require("../middleware/validationMiddleware");
var router = express.Router();

router.get("/users", [
  authMiddleware,
  isAdmin,
  getUsers
]);

router.post("/login", [validate(loginSchema), login]);
router.post("/createUser", [
  authMiddleware,
  isAdmin,
  validate(createUserSchema),
  createUser
]);
router.get("/user/:user_uuid", [
  authMiddleware,
  isAdminOrSelf("user_uuid"),
  validateParams(getUserParamSchema),
  getUser
]);
router.get("/provider/:user_uuid", [
  authMiddleware,
  isAdminOrSelf("user_uuid"),
  validateParams(getProviderParamSchema),
  getProvider
]);
router.post("/provider/:uuid", [authMiddleware, isAdmin, setProvider]);
router.post("/user/:uuid", [
  authMiddleware,
  isAdmin,
  validateParams(updateUserParamSchema),
  validate(updateUserSchema),
  updateUser
]);
router.delete("/user/:uuid", [
  authMiddleware,
  isAdmin,
  validateParams(deleteUserParamSchema),
  deleteUser
]);

router.post("/validateUser", [
  authMiddleware,
  isAdmin,
  validate(validateUserSchema),
  validateUser
]);
router.post("/user/reset-password/:uuid", [
  authMiddleware,
  isAdmin,
  validateParams(resetPassswordParamSchema),
  validate(resetPassswordSchema),
  resetPassword
]);

module.exports = router;

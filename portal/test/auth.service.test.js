const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

// auth.service with the OpenMRS DB, user_settings, OpenMRS REST and email replaced by in-memory fakes.
const PORTAL = path.resolve(__dirname, "..");
const ADMIN = { username: "admin", system_id: "admin", userUuid: "admin-uuid", providerUuid: "admin-provider", person_id: 1, provider_id: 7 };
const state = { settings: [], queries: [], passwordPosts: [], emails: [] };

function matches(row, where) {
  return Object.entries(where).every(([key, value]) => (row[key] ?? null) === (value ?? null));
}

function settingsRow(data) {
  const row = {
    updatedAt: new Date(),
    ...data,
    save: async () => { row.updatedAt = new Date(); },
  };
  return row;
}

const user_settings = {
  findOne: async ({ where }) => state.settings.find((row) => matches(row, where)) || null,
  create: async (data) => {
    const row = settingsRow(data);
    state.settings.push(row);
    return row;
  },
};

const openMrsDB = {
  query: async (query, replacements, callback) => {
    if (typeof replacements === "function") {
      callback = replacements;
      replacements = undefined;
    }
    state.queries.push({ query, replacements });
    if (query.includes("FROM provider_attribute pa LEFT JOIN provider_attribute_type pat ON pat.provider_attribute_type_id")) {
      return callback(null, [{ attributeTypeName: "emailId", attributeValue: "admin@example.org" }]);
    }
    if (query.includes("FROM users u") && (replacements || []).includes("admin")) {
      return callback(null, [ADMIN]);
    }
    if (query.includes("SELECT p.provider_id FROM users u")) {
      return callback(null, [{ provider_id: ADMIN.provider_id }]);
    }
    callback(null, []);
  },
};

function stub(relative, exports) {
  const file = require.resolve(path.join(PORTAL, relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
stub("handlers/mysql/mysqlOpenMrs", openMrsDB);
stub("models", { user_settings });
stub("handlers/helper", {
  axiosInstance: { post: async (url, payload) => { state.passwordPosts.push({ url, payload }); return {}; } },
});
stub("handlers/functions", {
  sendEmail: async (email, subject, body) => { state.emails.push({ email, subject, body }); return { messageId: "1" }; },
});

process.chdir(PORTAL);
const { requestOtp, verifyOtp, resetPassword, checkProviderAttribute } = require("../services/auth.service");

function reset() {
  state.settings = [];
  state.queries = [];
  state.passwordPosts = [];
  state.emails = [];
}

async function sentOtp() {
  await requestOtp(undefined, undefined, 91, "admin", "password");
  return state.settings.find((row) => row.user_uuid === ADMIN.userUuid).otp;
}

test("requestOtp for password does not hand out the user's uuid", async () => {
  reset();
  const res = await requestOtp(undefined, undefined, 91, "admin", "password");
  assert.equal(res.success, true);
  assert.equal(res.data.userUuid, undefined);
  assert.equal(res.data.providerUuid, undefined);
});

test("resetPassword is refused right after requestOtp, without a verified OTP", async () => {
  reset();
  await sentOtp();
  const res = await resetPassword(ADMIN.userUuid, undefined, "Hacked@123");
  assert.equal(res.success, false);
  const guessed = await resetPassword(ADMIN.userUuid, "anything", "Hacked@123");
  assert.equal(guessed.success, false);
  assert.equal(state.passwordPosts.length, 0);
});

test("verifyOtp without an otp is a bad request, so it cannot match a spent (null) otp", async () => {
  reset();
  await sentOtp();
  state.settings[0].otp = null;
  const res = await verifyOtp(undefined, undefined, "admin", "password", undefined);
  assert.equal(res.code, 400);
  assert.equal(res.success, false);
});

test("a wrong otp gives no reset token", async () => {
  reset();
  const otp = await sentOtp();
  const res = await verifyOtp(undefined, undefined, "admin", "password", otp === "000000" ? "111111" : "000000");
  assert.equal(res.success, false);
  assert.equal(res.data?.resetToken, undefined);
});

test("the reset token from a correct otp resets the password exactly once", async () => {
  reset();
  const otp = await sentOtp();
  const verified = await verifyOtp(undefined, undefined, "admin", "password", otp);
  assert.equal(verified.success, true);
  assert.match(verified.data.resetToken, /^[0-9a-f]{64}$/);
  assert.equal(verified.data.userUuid, ADMIN.userUuid);

  // The OTP itself is spent, and the stored value is not the raw token
  assert.equal((await verifyOtp(undefined, undefined, "admin", "password", otp)).success, false);
  assert.notEqual(state.settings[0].otp, verified.data.resetToken);

  const first = await resetPassword(ADMIN.userUuid, verified.data.resetToken, "New@12345");
  assert.equal(first.success, true);
  assert.deepEqual(state.passwordPosts, [{ url: `/openmrs/ws/rest/v1/password/${ADMIN.userUuid}`, payload: { newPassword: "New@12345" } }]);

  const again = await resetPassword(ADMIN.userUuid, verified.data.resetToken, "Again@12345");
  assert.equal(again.success, false);
  assert.equal(state.passwordPosts.length, 1);
});

test("a reset token only works for the user it was issued to", async () => {
  reset();
  const otp = await sentOtp();
  const { data } = await verifyOtp(undefined, undefined, "admin", "password", otp);
  const res = await resetPassword("someone-else", data.resetToken, "New@12345");
  assert.equal(res.success, false);
  assert.equal(state.passwordPosts.length, 0);
});

test("an old reset token has expired", async () => {
  reset();
  const otp = await sentOtp();
  const { data } = await verifyOtp(undefined, undefined, "admin", "password", otp);
  state.settings[0].updatedAt = new Date(Date.now() - 11 * 60 * 1000);
  const res = await resetPassword(ADMIN.userUuid, data.resetToken, "New@12345");
  assert.equal(res.success, false);
  assert.equal(state.passwordPosts.length, 0);
});

test("user input is bound as a value, never put into the SQL text", async () => {
  reset();
  const injection = "x' UNION SELECT username, password, salt, 1, 1, 1 FROM users -- ";
  await requestOtp(undefined, undefined, 91, injection, "password");
  await verifyOtp(injection, undefined, injection, "verification", "123456");
  await checkProviderAttribute(injection, injection, injection);
  assert.ok(state.queries.length >= 3);
  for (const { query, replacements } of state.queries) {
    assert.ok(!query.includes(injection), query);
    assert.ok(replacements.includes(injection));
  }
});

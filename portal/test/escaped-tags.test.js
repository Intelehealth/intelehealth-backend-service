const test = require("node:test");
const assert = require("node:assert/strict");
const { Sequelize, DataTypes } = require("sequelize");
const { restoreEscapedTags } = require("../handlers/escaped-tags");
const defineObs = require("../openmrs_models/obs");

const sequelize = new Sequelize("db", "user", "", { dialect: "mysql", logging: false });
const Obs = defineObs(sequelize, DataTypes);
const Encounter = sequelize.define("encounter", { encounter_id: { type: DataTypes.INTEGER, primaryKey: true } });
Encounter.hasMany(Obs, { as: "obs", foreignKey: "encounter_id" });

const escaped = "\u25ba&lt;b&gt;Diarrhea&lt;/b&gt;: &lt;br/&gt;\u2022 Duration - 2 Days.&lt;BR /&gt;";
const restored = "\u25ba<b>Diarrhea</b>: <br/>\u2022 Duration - 2 Days.<br/>";

const complaints = (text) =>
  text.replace(/\u25ba/g, "").split("<b>").slice(1).map((part) => part.split("<")[0]);

test("restores bold and line break tags", () => {
  assert.equal(restoreEscapedTags(escaped), restored);
  assert.deepEqual(complaints(restoreEscapedTags(escaped)), ["Diarrhea"]);
});

test("keeps other escaped tags and plain values as they are", () => {
  const script = "&lt;script&gt;x&lt;/script&gt;&lt;b onclick=x&gt;";
  assert.equal(restoreEscapedTags(script), script);
  [restored, "", "No", "a < b", null, undefined, 5, false].forEach((value) => {
    assert.equal(restoreEscapedTags(value), value);
  });
});

test("keeps bilingual JSON text valid", () => {
  const value = JSON.stringify({ en: escaped, hi: "&lt;b&gt;\u0926\u0938\u094d\u0924&lt;/b&gt;" });
  assert.equal(JSON.parse(restoreEscapedTags(value)).en, restored);
});

test("obs rows are sent with restored tags, also inside an encounter", () => {
  const row = Encounter.build(
    { encounter_id: 1, obs: [{ obs_id: 1, value_text: escaped }, { obs_id: 2, value_text: null }] },
    { include: [{ model: Obs, as: "obs" }] }
  );
  const sent = JSON.parse(JSON.stringify(row));
  assert.equal(sent.obs[0].value_text, restored);
  assert.equal(sent.obs[1].value_text, null);
  assert.equal(row.obs[0].value_text, restored);
});

test("a row read without value_text does not gain the field", () => {
  const sent = JSON.parse(JSON.stringify(Obs.build({ obs_id: 3 }, { raw: true, attributes: ["obs_id"] })));
  assert.equal("value_text" in sent, false);
});

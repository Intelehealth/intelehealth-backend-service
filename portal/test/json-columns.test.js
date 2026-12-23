const test = require("node:test");
const assert = require("node:assert/strict");
const { Sequelize, DataTypes } = require("sequelize");
const { parseJsonColumn, parseJsonColumnsOnRead } = require("../handlers/json-columns");

const setup = () => {
  const sequelize = new Sequelize({ dialect: "mysql", logging: false });
  const Result = sequelize.define("result", { response: DataTypes.JSON, note: DataTypes.TEXT });
  const Parent = sequelize.define("parent", { name: DataTypes.STRING });
  Parent.hasMany(Result, { as: "results" });
  parseJsonColumnsOnRead([Result, Parent]);
  return { Result, Parent };
};

test("a JSON column returned as text is parsed on a model instance", async () => {
  const { Result } = setup();
  const row = Result.build({ id: 1, response: '{"a":[1]}', note: '{"keep":"text"}' }, { raw: true, isNewRecord: false });
  await Result.runHooks("afterFind", row, {});
  assert.deepEqual(row.response, { a: [1] });
  assert.equal(row.note, '{"keep":"text"}');
  assert.equal(row.changed(), false);
  assert.deepEqual(row.toJSON().response, { a: [1] });
});

test("raw rows and lists are parsed", async () => {
  const { Result } = setup();
  const rows = [{ id: 1, response: "[1,2]" }, { id: 2, response: '"text"' }];
  await Result.runHooks("afterFind", rows, { raw: true });
  assert.deepEqual(rows.map((r) => r.response), [[1, 2], "text"]);
});

test("included rows are parsed", async () => {
  const { Parent, Result } = setup();
  const parent = Parent.build(
    { id: 1, name: "p", results: [{ id: 2, response: '{"b":1}' }] },
    { raw: true, isNewRecord: false, include: [{ model: Result, as: "results" }] }
  );
  await Parent.runHooks("afterFind", [parent], {});
  assert.deepEqual(parent.results[0].response, { b: 1 });
});

test("values already parsed by the driver are untouched", () => {
  const value = { a: 1 };
  assert.equal(parseJsonColumn(value, "x"), value);
  for (const other of [null, undefined, "", "plain text", 0, false]) {
    assert.equal(parseJsonColumn(other, "x"), other);
  }
});

test("malformed JSON is kept as text and never throws", () => {
  assert.equal(parseJsonColumn('{"a":', "x"), '{"a":');
  assert.deepEqual(parseJsonColumn('{"en":"line\\nbreak","hi":"बुखार"}', "x"), { en: "line\nbreak", hi: "बुखार" });
});

test("no result is accepted", async () => {
  const { Result } = setup();
  await Result.runHooks("afterFind", null, {});
  await Result.runHooks("afterFind", [], {});
});

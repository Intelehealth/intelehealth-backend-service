const { logStream } = require("../logger/index");

const LOOKS_LIKE_JSON = /^\s*[[{"]/;

const jsonAttributesOf = (model) =>
  Object.entries(model?.rawAttributes || {})
    .filter(([, attribute]) => attribute?.type?.key === "JSON")
    .map(([name]) => name);

const parseJsonColumn = (value, context) => {
  if (typeof value !== "string" || !LOOKS_LIKE_JSON.test(value)) {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    logStream("error", `JSON column kept as text, not valid JSON: ${context}`);
    return value;
  }
};

const parseRow = (row, model) => {
  if (!row || typeof row !== "object") {
    return;
  }
  const isInstance = Boolean(row.dataValues);
  const rowModel = isInstance ? row.constructor : model;
  const values = isInstance ? row.dataValues : row;

  jsonAttributesOf(rowModel).forEach((name) => {
    if (typeof values[name] !== "string") {
      return;
    }
    const parsed = parseJsonColumn(values[name], `${rowModel.name}.${name} id=${values.id ?? "unknown"}`);
    values[name] = parsed;
    if (isInstance && row._previousDataValues) {
      row._previousDataValues[name] = parsed;
    }
  });

  if (isInstance) {
    Object.values(values).forEach((value) => {
      (Array.isArray(value) ? value : [value]).forEach((child) => {
        if (child?.dataValues) {
          parseRow(child);
        }
      });
    });
  }
};

const parseJsonColumnsOnRead = (models) => {
  models.forEach((model) => {
    model.addHook("afterFind", "parseJsonColumns", (result) => {
      (Array.isArray(result) ? result : [result]).forEach((row) => parseRow(row, model));
    });
  });
};

module.exports = { parseJsonColumn, parseJsonColumnsOnRead };

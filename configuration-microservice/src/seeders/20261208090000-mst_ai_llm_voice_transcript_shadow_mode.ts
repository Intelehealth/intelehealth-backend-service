import { QueryInterface, QueryTypes } from "sequelize";

const KEY = "shadow_mode";

function withShadowMode(raw: unknown, present: boolean): string {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  }
  const base = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...(parsed as Record<string, unknown>) } : {};
  if (present) {
    base[KEY] = false;
  } else {
    delete base[KEY];
  }
  return JSON.stringify(base);
}

module.exports = {
  up: (queryInterface: QueryInterface): Promise<void> =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.bulkInsert(
        "mst_ai_llm_voice_transcript",
        [{ key: KEY, name: "Shadow mode: record and generate, hide AI output from doctors", is_enabled: false }],
        { transaction }
      );
      const rows = await queryInterface.sequelize.query(
        "SELECT `value`, `default_value` FROM `dic_config` WHERE `key` = 'ai_llm_voice_transcript'",
        { type: QueryTypes.SELECT, transaction }
      ) as { value: unknown; default_value: unknown }[];
      if (rows.length) {
        await queryInterface.bulkUpdate(
          "dic_config",
          { value: withShadowMode(rows[0].value, true), default_value: withShadowMode(rows[0].default_value, true) },
          { key: "ai_llm_voice_transcript" },
          { transaction }
        );
      }
    }),

  down: (queryInterface: QueryInterface): Promise<void> =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.bulkDelete("mst_ai_llm_voice_transcript", { key: KEY }, { transaction });
      const rows = await queryInterface.sequelize.query(
        "SELECT `value`, `default_value` FROM `dic_config` WHERE `key` = 'ai_llm_voice_transcript'",
        { type: QueryTypes.SELECT, transaction }
      ) as { value: unknown; default_value: unknown }[];
      if (rows.length) {
        await queryInterface.bulkUpdate(
          "dic_config",
          { value: withShadowMode(rows[0].value, false), default_value: withShadowMode(rows[0].default_value, false) },
          { key: "ai_llm_voice_transcript" },
          { transaction }
        );
      }
    }),
};

import { QueryInterface } from 'sequelize';

/**
 * "Turn Server" switch: when enabled, the doctor webapp runs in Turn (WhatsApp) mode, the same as
 * IS_TURN_SERVER=true in its env. Seeded OFF (Admin Actions → Turn Server → toggle + Publish).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: (queryInterface: QueryInterface): Promise<void> => queryInterface.sequelize.transaction(
    async (transaction) => {
      await queryInterface.bulkInsert('mst_features', [
        { key: 'turn_server_section', name: 'Turn Server', is_enabled: false, platform: 'Both' },
      ], { transaction });

      await queryInterface.bulkInsert('dic_config', [
        { key: 'turn_server_section', value: false, type: 'boolean', default_value: false },
      ], { transaction });
    }),

  down: (queryInterface: QueryInterface): Promise<void> => queryInterface.sequelize.transaction(
    async (transaction) => {
      await queryInterface.bulkDelete('mst_features', { key: ['turn_server_section'] }, { transaction });
      await queryInterface.bulkDelete('dic_config', { key: ['turn_server_section'] }, { transaction });
    })
};

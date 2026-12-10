'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('call_transcript_feedback', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.BIGINT
      },
      visit_id: {
        type: Sequelize.STRING(36),
        allowNull: false
      },
      call_transcript_id: {
        type: Sequelize.BIGINT,
        allowNull: true,
        references: {
          model: 'call_transcripts',
          key: 'id'
        },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE'
      },
      note_obs_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true
      },
      user_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true
      },
      rating: {
        type: Sequelize.ENUM('flag', 'helpful'),
        allowNull: false
      },
      reason: {
        type: Sequelize.STRING(20),
        allowNull: true
      },
      comment: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      created_at: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updated_at: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });

    await queryInterface.addIndex('call_transcript_feedback', ['visit_id']);
    await queryInterface.addIndex('call_transcript_feedback', ['call_transcript_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('call_transcript_feedback');
  }
};

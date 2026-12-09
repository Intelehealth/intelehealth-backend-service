'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class call_transcript_feedback extends Model {
    static associate(models) {
      call_transcript_feedback.belongsTo(models.call_transcript, { foreignKey: 'call_transcript_id', onDelete: 'SET NULL' });
    }
  };
  call_transcript_feedback.init({
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true
    },
    visit_id: {
      type: DataTypes.STRING(36),
      allowNull: false
    },
    call_transcript_id: {
      type: DataTypes.BIGINT,
      allowNull: true
    },
    note_obs_uuid: DataTypes.STRING(36),
    user_uuid: DataTypes.STRING(36),
    rating: {
      type: DataTypes.ENUM('flag', 'helpful'),
      allowNull: false
    },
    reason: DataTypes.STRING(20),
    comment: DataTypes.TEXT
  }, {
    sequelize,
    modelName: 'call_transcript_feedback',
    tableName: 'call_transcript_feedback',
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });
  return call_transcript_feedback;
};

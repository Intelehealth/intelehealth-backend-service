"use strict";

const fs = require("fs");
const path = require("path");
const Sequelize = require("sequelize");
const { parseJsonColumnsOnRead } = require("../handlers/json-columns");
const basename = path.basename(__filename);
const db = {};

const {
  MYSQL_DB,
  MYSQL_USERNAME,
  MYSQL_PASS,
  MYSQL_DIALECT,
  MYSQL_HOST,
  MYSQL_PORT,
} = process.env;

const sequelize = new Sequelize({
  dialect: MYSQL_DIALECT || "mysql",
  host: MYSQL_HOST || "localhost",
  port: MYSQL_PORT || 3306,
  username: MYSQL_USERNAME || "root",
  password: MYSQL_PASS,
  database: MYSQL_DB || "mindmap_server",
  logging: false,
  pool: {
    max: 20,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
});

fs.readdirSync(__dirname)
  .filter((file) => {
    return (
      file.indexOf(".") !== 0 && file !== basename && file.slice(-3) === ".js"
    );
  })
  .forEach((file) => {
    const model = require(path.join(__dirname, file))(
      sequelize,
      Sequelize.DataTypes
    );
    db[model.name] = model;
  });

Object.keys(db).forEach((modelName) => {
  if (db[modelName].associate) {
    db[modelName].associate(db);
  }
});

parseJsonColumnsOnRead(Object.values(db));

db.sequelize = sequelize;
db.Sequelize = Sequelize;

module.exports = db;

const {
  sequelize
} = require("../../openmrs_models");
const connectDatabase = {
  /**
   * Run a raw query on the OpenMRS DB
   * @param { string } query - SQL, with ? for each bound value
   * @param { array|function } [replacements] - values for the ? placeholders, or the callback
   * @param { function } [callback] - (err, results, metadata)
   */
  query: async function(query, replacements, callback){
    if (typeof replacements === 'function') {
      callback = replacements;
      replacements = undefined;
    }
    let error, metadata= null;
    let result = [];
    try{
      [result, metadata] = await sequelize.query(query, replacements ? { replacements } : undefined);
    } catch(err){
      error = err;
    }
    if(callback && typeof callback === 'function') callback(error,result,metadata);
  }
};

module.exports = connectDatabase;

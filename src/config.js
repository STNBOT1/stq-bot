// The bot's settings. One code, several accounts: each copy of the bot on the server picks its own
// settings file with STQ_CONFIG in its .env (default config.json = @STQ_sa; config.sport.json = the football account).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const file = path.join(__dirname, '..', process.env.STQ_CONFIG || 'config.json');
const config = require(file);
config.brand = { handle: '@STQ_sa', ...(config.brand || {}) };
module.exports = config;

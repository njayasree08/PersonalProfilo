// Vercel serverless entry point — routes all /api/* requests to the
// shared request handler in server.js (see vercel.json rewrites).
module.exports = require('../server.js');

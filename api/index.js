// Vercel serverless entry point — routes all /api/* requests to the
// shared request handler in backend.js (see vercel.json rewrites).
module.exports = require('../backend.js');

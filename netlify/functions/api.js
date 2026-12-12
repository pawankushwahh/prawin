// Netlify entry point: wraps the Express app as one serverless function.
process.env.SERVERLESS = '1';
const serverless = require('serverless-http');
const { app } = require('../../server');

const run = serverless(app);
const PREFIX = '/.netlify/functions/api';

exports.handler = (event, context) => {
  if (event.path.startsWith(PREFIX)) event.path = event.path.slice(PREFIX.length) || '/';
  return run(event, context);
};

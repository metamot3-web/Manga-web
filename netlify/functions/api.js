const serverless = require("serverless-http");
const app = require("../../src/server.js");

const handler = serverless(app);

module.exports.handler = async (event, context) => {
  // Pastikan path yang masuk ke Express tetap diawali /api
  if (event.path && event.path.startsWith("/.netlify/functions/api")) {
    event.path = event.path.replace("/.netlify/functions/api", "");
  }
  if (event.path && !event.path.startsWith("/api")) {
    event.path = "/api" + (event.path === "/" ? "" : event.path);
  }
  return handler(event, context);
};

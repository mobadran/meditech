import { createApp, validateSecurityConfiguration } from './app.js';
import { getSettings } from './config.js';
import { closePool } from './db.js';

const settings = getSettings();
validateSecurityConfiguration(settings);

const app = createApp();
const server = app.listen(settings.port, settings.host, () => {
  console.log(`${settings.appName} listening on http://${settings.host}:${settings.port}${settings.apiPrefix}`);
});

async function shutdown(signal) {
  console.log(`Received ${signal}; shutting down...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

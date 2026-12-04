import { createApp } from './app.js';
import { config } from './config.js';
import { connectDatabase, mongoose } from './db.js';
import { ensureIndexes } from './models/index.js';
import { attachSockets } from './sockets.js';
import { startJobs } from './jobs.js';
import { upgradeV2 } from './scripts/upgrade-v2.js';
import { JobState } from './models/social.js';
try {
  await connectDatabase();
  if (!await JobState.exists({ name: 'schema_v2' })) await upgradeV2();
  await ensureIndexes();
  const server = createApp().listen(config.port, config.host, () => console.log(`Vibify API: http://${config.host}:${config.port}; database: ${mongoose.connection.name}`));
  const sockets = attachSockets(server), stopJobs = startJobs();
  server.on('error', error => { console.error('HTTP server failed:', error.code); mongoose.disconnect().finally(() => process.exit(1)); });
  let closing = false;
  const shutdown = async () => {
    if (closing) return; closing = true;
    await stopJobs(); await sockets.close(); server.closeAllConnections();
    await mongoose.disconnect(); process.exit(0);
  };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} catch (error) { console.error('Unable to start Vibify:', error.name); await mongoose.disconnect(); process.exit(1); }

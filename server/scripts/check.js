import { connectDatabase, mongoose } from '../db.js';
import { checkIntegrity } from '../services/integrity.js';
try {
  await connectDatabase(); const result = await checkIntegrity();
  const info = await mongoose.connection.db.admin().buildInfo();
  console.log(JSON.stringify({ database: mongoose.connection.name, version: info.version, ...result }, null, 2));
  if (!result.valid) process.exitCode = 1;
} finally { await mongoose.disconnect(); }

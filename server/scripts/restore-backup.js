import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MongoClient, BSON } from 'mongodb';
import 'dotenv/config';
export async function restoreBackup(directory, targetName) {
  if (!/^vibify_recovery_[a-z0-9_]{1,80}$/.test(targetName || '')) throw new Error('Use a new database named vibify_recovery_<name>; existing databases are never overwritten.');
  const base = path.resolve(directory), manifest = JSON.parse(await fs.readFile(path.join(base, 'manifest.json'), 'utf8'));
  if (!manifest.verifiedRestore) throw new Error('This backup has not passed restore verification.');
  const client = await MongoClient.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vibify');
  const hash = data => createHash('sha256').update(data).digest('hex');
  try {
    if ((await client.db().admin().listDatabases()).databases.some(db => db.name === targetName)) throw new Error('Recovery database already exists. Choose a new name.');
    const recovered = client.db(targetName);
    let documents = 0;
    for (const item of manifest.collections) {
      const file = path.resolve(base, item.file);
      if (path.dirname(file) !== base) throw new Error('Invalid backup file path.');
      const data = await fs.readFile(file, 'utf8'); if (hash(data) !== item.sha256) throw new Error(`Checksum mismatch: ${item.name}`);
      await recovered.createCollection(item.name, item.options);
      const rows = data ? data.split('\n').map(row => BSON.EJSON.parse(row, { relaxed: false })) : [];
      if (rows.length) await recovered.collection(item.name).insertMany(rows);
      const actual = (await recovered.collection(item.name).find().sort({ _id: 1 }).toArray()).map(row => BSON.EJSON.stringify(row, { relaxed: false })).join('\n');
      if (hash(actual) !== item.sha256 || await recovered.collection(item.name).countDocuments() !== item.count) throw new Error(`Restore verification failed: ${item.name}`);
      documents += rows.length;
    }
    // Enable expiry only after byte-for-byte verification. Historical expired records
    // may subsequently expire normally in the recovered application.
    for (const item of manifest.collections) for (const { key, name, v: _v, ns: _ns, ...options } of item.indexes) if (name !== '_id_') await recovered.collection(item.name).createIndex(key, { name, ...options });
    return { database: targetName, collections: manifest.collections.length, documents, verified: true, sourceUnchanged: true };
  } finally { await client.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server/scripts/restore-backup.js')) console.log(JSON.stringify(await restoreBackup(process.argv[2], process.argv[3])));


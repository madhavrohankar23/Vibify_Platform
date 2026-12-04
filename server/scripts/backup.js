import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { MongoClient, BSON } from 'mongodb';
import 'dotenv/config';

export async function backupAndVerify(uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vibify') {
  const directory = path.resolve('.migration', `v2-backup-${new Date().toISOString().replaceAll(':', '-')}`);
  await fs.mkdir(directory, { recursive: true });
  const digest = data => createHash('sha256').update(data).digest('hex');
  const sourceFiles = [];
  async function copySource(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (['node_modules', '.migration', '.git', 'dist', 'artifacts', 'test-results', 'playwright-report'].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await copySource(file);
      else if (entry.isFile()) {
        const relative = path.relative(process.cwd(), file), data = await fs.readFile(file);
        const target = path.join(directory, 'source', relative);
        await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, data);
        sourceFiles.push({ path: relative, bytes: data.length, sha256: digest(data) });
      }
    }
  }
  await copySource(process.cwd());
  const client = await MongoClient.connect(uri);
  const restoreName = `vibify_restore_test_${randomUUID().replaceAll('-', '')}`;
  const manifest = { created_at: new Date(), sourceFiles, collections: [], verifiedRestore: false };
  try {
    const db = client.db(); manifest.database = db.databaseName;
    for (const collection of await db.listCollections({ type: 'collection' }).toArray()) {
      const rows = await db.collection(collection.name).find().sort({ _id: 1 }).toArray();
      const data = rows.map(row => BSON.EJSON.stringify(row, { relaxed: false })).join('\n');
      const file = `${collection.name}.ejsonl`;
      await fs.writeFile(path.join(directory, file), data);
      const indexes = await db.collection(collection.name).indexes();
      manifest.collections.push({ name: collection.name, file, count: rows.length, sha256: digest(data), options: collection.options, indexes });
    }
    // Restore only into a new disposable database, never into the user's database.
    const restore = client.db(restoreName);
    for (const item of manifest.collections) {
      const data = await fs.readFile(path.join(directory, item.file), 'utf8');
      if (digest(data) !== item.sha256) throw new Error('Backup checksum mismatch');
      await restore.createCollection(item.name, item.options);
      const docs = data ? data.split('\n').map(line => BSON.EJSON.parse(line, { relaxed: false })) : [];
      if (docs.length) await restore.collection(item.name).insertMany(docs);
      for (const { key, name, v: _v, ns: _ns, ...options } of item.indexes) if (name !== '_id_') await restore.collection(item.name).createIndex(key, { name, ...options });
      const restored = await restore.collection(item.name).find().sort({ _id: 1 }).toArray();
      if (restored.length !== item.count || digest(restored.map(row => BSON.EJSON.stringify(row, { relaxed: false })).join('\n')) !== item.sha256) throw new Error('Restored backup differs from source');
    }
    manifest.verifiedRestore = true;
    await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ directory, database: manifest.database, sourceFiles: sourceFiles.length, collections: manifest.collections.length, documents: manifest.collections.reduce((sum, item) => sum + item.count, 0), verifiedRestore: true }));
    return directory;
  } finally {
    if (/^vibify_restore_test_[a-f0-9]{32}$/.test(restoreName)) await client.db(restoreName).dropDatabase();
    await client.close();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server/scripts/backup.js')) await backupAndVerify();

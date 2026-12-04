import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { connectDatabase, mongoose } from '../db.js';
const exec = promisify(execFile);
test('migration is repeatable, validates references, backs up, and guards rollback', async () => {
  const db = `vibify_test_${randomUUID().replaceAll('-', '')}`;
  const uri = `mongodb://127.0.0.1:27017/${db}`;
  const root = path.resolve('.migration'); await fs.mkdir(root, { recursive: true });
  const file = path.join(root, `fixture-${db}.json`);
  const a = randomUUID(), b = randomUUID(), now = new Date().toISOString();
  const source = { tables: { profiles: [{ id: randomUUID(), user_id: a, username: 'migration_a', display_name: 'A', created_at: now }, { id: randomUUID(), user_id: b, username: 'migration_b', display_name: 'B', created_at: now }], follows: [{ id: randomUUID(), follower_id: a, following_id: b, created_at: now }] }, users: [], warnings: [], mediaObjects: [] };
  await fs.writeFile(file, JSON.stringify(source));
  const run = (...args) => exec(process.execPath, ['server/scripts/migrate.js', ...args], { cwd: process.cwd(), env: { ...process.env, MONGODB_URI: uri }, maxBuffer: 200000 });
  try {
    const first = await run('--source', file); assert.match(first.stdout, /"status": "validated"/);
    const directory = JSON.parse(first.stdout.slice(first.stdout.indexOf('{'), first.stdout.lastIndexOf('}') + 1)).runDir;
    const second = await run('--source', file); assert.match(second.stdout, /"inserted": 0/);
    await connectDatabase(uri);
    assert.equal(await mongoose.connection.db.collection('users').countDocuments(), 2);
    assert.equal(await mongoose.connection.db.collection('follows').countDocuments(), 1);
    const original = await mongoose.connection.db.collection('profiles').findOne({ user_id: a });
    await mongoose.connection.db.collection('profiles').updateOne({ user_id: a }, { $set: { bio: 'Subsequent app edit' } });
    await assert.rejects(run('--rollback', directory), error => /Rollback refused/.test(error.stderr));
    await mongoose.connection.db.collection('profiles').replaceOne({ user_id: a }, original);
    const rollback = await run('--rollback', directory); assert.match(rollback.stdout, /Rollback verified/);
    assert.equal(await mongoose.connection.db.collection('profiles').countDocuments(), 0);
    assert.equal(await mongoose.connection.db.collection('users').countDocuments(), 0);
  } finally {
    if (mongoose.connection.readyState !== 1) await connectDatabase(uri);
    assert.equal(mongoose.connection.name, db); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await fs.unlink(file);
  }
});

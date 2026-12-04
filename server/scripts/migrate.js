import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EJSON } from 'bson';
import { connectDatabase, mongoose } from '../db.js';
import { resources, User, ensureIndexes } from '../models/index.js';
import { storeMedia } from '../services/media.js';
import { checkIntegrity } from '../services/integrity.js';
const tables = Object.keys(resources).filter(t => t !== 'saved_posts');
const root = path.resolve('.migration');
const digest = data => createHash('sha256').update(data).digest('hex');
const json = data => EJSON.stringify(data, { relaxed: false });
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sorted(value[k])])) : value;
const fingerprint = value => digest(JSON.stringify(sorted(JSON.parse(json(value)))));
const write = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2), { mode: 0o600 });
let runDir, manifest;
async function journal() { await write(path.join(runDir, 'manifest.json'), manifest); }
async function collectionFingerprint(name) {
  const docs = await mongoose.connection.db.collection(name).find().sort({ _id: 1 }).toArray();
  return fingerprint(docs);
}
async function backupTarget() {
  const result = {};
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) result[name] = await mongoose.connection.db.collection(name).find().toArray();
  const data = json(result); await fs.writeFile(path.join(runDir, 'target-before.ejson'), data, { mode: 0o600 });
  manifest.targetBackupHash = digest(data); await journal();
}
async function fetchSource(url, key) {
  const headers = { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'count=exact' };
  const source = { tables: {}, users: [], mediaObjects: [], coverage: {}, warnings: [] };
  for (const table of tables) {
    const rows = []; let total;
    for (let offset = 0; ; offset += 1000) {
      const response = await fetch(`${url}/rest/v1/${table}?select=*&order=id&offset=${offset}&limit=1000`, { headers, signal: AbortSignal.timeout(30000) });
      if (!response.ok) { source.warnings.push(`${table}: HTTP ${response.status}, export inaccessible`); break; }
      const range = response.headers.get('content-range'); if (range) total = Number(range.split('/')[1]);
      const page = await response.json(); rows.push(...page); if (page.length < 1000) break;
    }
    if (Number.isFinite(total) && rows.length !== total) throw new Error(`Source count changed during export: ${table}`);
    source.tables[table] = rows; source.coverage[table] = { visibleRows: rows.length, count: total ?? null };
    console.log(`Exported ${table}: ${rows.length} visible rows`);
  }
  let authExport = true;
  for (let page = 1; ; page++) {
    const response = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers, signal: AbortSignal.timeout(30000) });
    if (!response.ok) { authExport = false; source.warnings.push(`Account export inaccessible (HTTP ${response.status}); public identity IDs will be reserved for verified claims. Private tables may contain invisible rows.`); break; }
    const data = await response.json(); source.users.push(...data.users); if (data.users.length < 1000) break;
  }
  source.authExport = authExport;
  for (const bucket of ['avatars', 'posts', 'stories', 'voice-notes', 'chat-media']) {
    const walk = async (prefix, depth = 0) => {
      if (depth > 12) throw new Error('Storage folder depth exceeded');
      for (let offset = 0; ; offset += 1000) {
        const response = await fetch(`${url}/storage/v1/object/list/${bucket}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }), signal: AbortSignal.timeout(30000) });
        if (!response.ok) { source.warnings.push(`${bucket} storage enumeration: HTTP ${response.status}`); return; }
        const rows = await response.json();
        for (const row of rows) { const objectPath = prefix ? `${prefix}/${row.name}` : row.name; if (!row.id) await walk(objectPath, depth + 1); else source.mediaObjects.push({ bucket, path: objectPath, metadata: row }); }
        if (rows.length < 1000) break;
      }
    };
    await walk('');
  }
  return source;
}
async function insert(Model, data) {
  const existing = await Model.findOne({ id: data.id }).lean();
  if (existing) { manifest.skipped[Model.collection.name] = (manifest.skipped[Model.collection.name] || 0) + 1; return; }
  const doc = new Model(data); await doc.validate();
  // Journal the intent before the insert so an interrupted run remains recoverable.
  const entry = { collection: Model.collection.name, id: doc.id, state: 'pending' }; manifest.inserted.push(entry); await journal();
  await doc.save({ timestamps: false }); entry.state = 'inserted'; entry.hash = fingerprint(doc.toObject()); await journal();
}
async function migrate(source, sourceUrl, key) {
  const users = new Map(source.users.map(u => [u.id, u]));
  for (const p of source.tables.profiles || []) if (!users.has(p.user_id)) users.set(p.user_id, { id: p.user_id, created_at: p.created_at });
  for (const u of users.values()) {
    const password = u.encrypted_password || u.password_hash;
    const validHash = typeof password === 'string' && /^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(password);
    await insert(User, { id: u.id, ...(u.email ? { email: u.email.toLowerCase() } : {}), ...(validHash ? { password_hash: password } : {}), needs_claim: !validHash, created_at: u.created_at, updated_at: u.updated_at || u.created_at });
  }
  const mediaJobs = new Map();
  for (const [table, rows] of Object.entries(source.tables)) for (const row of rows) for (const field of ['avatar_url', 'image_url', 'audio_url']) if (row[field]) {
    const url = row[field].split('?')[0];
    const owner = row.user_id || row.sender_id;
    const bucket = table === 'profiles' ? 'avatars' : table === 'messages' ? (field === 'audio_url' ? 'voice-notes' : 'chat-media') : table;
    mediaJobs.set(url, { owner, bucket, url });
  }
  for (const obj of source.mediaObjects || []) {
    const url = `${sourceUrl}/storage/v1/object/public/${obj.bucket}/${obj.path}`;
    if (!mediaJobs.has(url)) mediaJobs.set(url, { url, owner: obj.path.split('/')[0], bucket: obj.bucket, sourceMetadata: obj.metadata });
  }
  for (const [url, job] of mediaJobs) {
    const existing = await mongoose.connection.db.collection('media.files').findOne({ 'metadata.sourceUrl': url });
    if (existing) { manifest.mediaMap[url] = `/api/media/${existing._id}`; continue; }
    let response;
    const trusted = sourceUrl && new URL(url).origin === new URL(sourceUrl).origin;
    try {
      response = await fetch(url, { headers: trusted ? { apikey: key, Authorization: `Bearer ${key}` } : {}, redirect: trusted ? 'error' : 'follow', signal: AbortSignal.timeout(30000) });
      if (!response.ok && trusted) response = await fetch(url.replace('/object/public/', '/object/authenticated/'), { headers: { apikey: key, Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 100 * 1024 * 1024) throw new Error('Media exceeds 100 MB migration limit');
      const filename = `${digest(url)}.bin`; await fs.writeFile(path.join(runDir, filename), buffer, { mode: 0o600 });
      const local = await storeMedia(buffer, filename, { ...job, sourceUrl: url, contentType: response.headers.get('content-type'), sourceHash: digest(buffer), migration: manifest.id });
      manifest.mediaMap[url] = local; manifest.media.push({ url, local, filename, sha256: digest(buffer), bytes: buffer.length }); await journal();
    } catch (error) { manifest.warnings.push(`Media unavailable: ${url}: ${error.message}`); await journal(); }
  }
  for (const table of tables) for (const sourceRow of source.tables[table] || []) {
    const row = { ...sourceRow };
    for (const field of ['avatar_url', 'image_url', 'audio_url']) if (row[field]) row[field] = manifest.mediaMap[row[field].split('?')[0]] || row[field];
    if (table === 'conversations') [row.user1_id, row.user2_id] = [row.user1_id, row.user2_id].sort();
    row.updated_at ||= row.created_at;
    await insert(resources[table], row);
  }
  const integrity = await checkIntegrity();
  const coverage = {};
  for (const table of tables) {
    const ids = (source.tables[table] || []).map(x => x.id);
    const matched = await resources[table].countDocuments({ id: { $in: ids } });
    coverage[table] = { exported: ids.length, matched };
    if (matched !== ids.length) integrity.errors.push(`${table} count mismatch`);
    for (const original of source.tables[table] || []) {
      const expected = { ...original };
      for (const field of ['avatar_url', 'image_url', 'audio_url']) if (expected[field]) expected[field] = manifest.mediaMap[expected[field].split('?')[0]] || expected[field];
      if (table === 'conversations') [expected.user1_id, expected.user2_id] = [expected.user1_id, expected.user2_id].sort();
      const cast = new resources[table](expected).toObject();
      const actual = await resources[table].findOne({ id: original.id }).lean();
      for (const field of Object.keys(original)) if (fingerprint(cast[field] ?? null) !== fingerprint(actual?.[field] ?? null)) integrity.errors.push(`${table}:${original.id}.${field} differs from the export; target was not overwritten`);
    }
  }
  let verifiedMedia = 0;
  const { bucket } = await import('../services/media.js');
  for (const [sourceUrl, local] of Object.entries(manifest.mediaMap)) {
    const file = await mongoose.connection.db.collection('media.files').findOne({ 'metadata.sourceUrl': sourceUrl });
    if (!file || local !== `/api/media/${file._id}`) { integrity.errors.push(`Missing migrated media: ${sourceUrl}`); continue; }
    const hash = createHash('sha256'); for await (const chunk of bucket().openDownloadStream(file._id)) hash.update(chunk);
    if (hash.digest('hex') !== file.metadata.sourceHash) integrity.errors.push(`GridFS checksum mismatch: ${sourceUrl}`); else verifiedMedia++;
  }
  manifest.verifiedMedia = verifiedMedia;
  integrity.valid = integrity.errors.length === 0;
  manifest.integrity = integrity; manifest.coverage = coverage;
  manifest.finalFingerprints = {};
  for (const table of ['users', ...tables, 'media.files', 'media.chunks']) manifest.finalFingerprints[table] = await collectionFingerprint(table);
  manifest.status = integrity.valid ? 'validated' : 'validation_failed'; await journal();
  if (!integrity.valid) throw new Error('Data integrity validation failed; source remains unchanged');
}
async function rollback(directory) {
  runDir = path.resolve(directory);
  if (!runDir.startsWith(root + path.sep)) throw new Error('Rollback manifest must be inside .migration');
  manifest = JSON.parse(await fs.readFile(path.join(runDir, 'manifest.json'), 'utf8'));
  if (manifest.database !== mongoose.connection.name) throw new Error('Wrong database for rollback');
  const backup = await fs.readFile(path.join(runDir, 'target-before.ejson'), 'utf8');
  if (digest(backup) !== manifest.targetBackupHash) throw new Error('Backup checksum mismatch');
  if (manifest.finalFingerprints) for (const [table, expected] of Object.entries(manifest.finalFingerprints)) if (await collectionFingerprint(table) !== expected) throw new Error(`Rollback refused: ${table} changed since migration. Preserve subsequent application data before manual recovery.`);
  // On an interrupted run, refuse to remove any changed inserted record.
  for (const entry of manifest.inserted) { const doc = await mongoose.connection.db.collection(entry.collection).findOne({ id: entry.id }); if (doc && (!entry.hash || fingerprint(doc) !== entry.hash)) throw new Error(`Rollback refused: unverified or changed record ${entry.collection}:${entry.id}`); }
  for (const entry of [...manifest.inserted].reverse()) await mongoose.connection.db.collection(entry.collection).deleteOne({ id: entry.id });
  const { bucket } = await import('../services/media.js');
  for (const file of await mongoose.connection.db.collection('media.files').find({ 'metadata.migration': manifest.id }).toArray()) await bucket().delete(file._id);
  manifest.status = 'rolled_back'; await journal(); console.log('Rollback verified and completed; original source untouched.');
}
try {
  await connectDatabase(); await ensureIndexes(); await fs.mkdir(root, { recursive: true });
  if (process.argv.includes('--rollback')) {
    const directory = process.argv[process.argv.indexOf('--rollback') + 1]; if (!directory) throw new Error('Provide the run directory after --rollback'); await rollback(directory);
  } else {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.LEGACY_AUTH_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLIC_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.LEGACY_AUTH_PUBLIC_KEY;
    const fileIndex = process.argv.indexOf('--source');
    if (fileIndex === -1 && (!url || !key)) throw new Error('Source URL/key or --source export.json required');
    const id = new Date().toISOString().replace(/[:.]/g, '-'); runDir = path.join(root, id); await fs.mkdir(runDir);
    manifest = { id, database: mongoose.connection.name, status: 'exporting', inserted: [], skipped: {}, mediaMap: {}, media: [], warnings: [] }; await journal();
    const source = fileIndex === -1 ? await fetchSource(url, key) : JSON.parse(await fs.readFile(process.argv[fileIndex + 1], 'utf8'));
    const exportData = JSON.stringify(source, null, 2); await fs.writeFile(path.join(runDir, 'source.json'), exportData, { mode: 0o600 });
    manifest.sourceHash = digest(exportData); manifest.warnings.push(...source.warnings || []); manifest.sourceCoverage = source.coverage; manifest.authExport = source.authExport; await journal();
    await backupTarget(); await migrate(source, url, key);
    console.log(JSON.stringify({ runDir, status: manifest.status, inserted: manifest.inserted.length, skipped: manifest.skipped, media: manifest.media.length, integrity: manifest.integrity, warnings: manifest.warnings }, null, 2));
  }
} catch (error) { if (manifest) { manifest.error = error.message; await journal(); } console.error(error.message); process.exitCode = 1; }
finally { await mongoose.disconnect(); }

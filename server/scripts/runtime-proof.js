import fs from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { MongoClient, GridFSBucket } from 'mongodb';
import { config } from '../config.js';
const file = new URL('../../.migration/runtime-proof.json', import.meta.url);
const base = `http://127.0.0.1:${config.port}`;
if (process.argv.includes('--prepare')) {
  const name = `restart_${randomUUID().slice(0, 8)}`;
  const response = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibify-Request': '1' }, body: JSON.stringify({ email: `${name}@example.test`, username: name, display_name: 'Restart verification', password: randomBytes(24).toString('base64url') }) });
  if (!response.ok) throw new Error(`Registration failed: ${response.status}`);
  const { user } = await response.json(); const cookie = response.headers.get('set-cookie').split(';')[0];
  const state = { userId: user.id, cookie, name }; await fs.writeFile(file, JSON.stringify(state), { mode: 0o600 });
  const form = new FormData(); form.append('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' }), 'proof.png');
  const uploaded = await fetch(`${base}/api/media/posts`, { method: 'POST', headers: { Cookie: cookie, 'X-Vibify-Request': '1' }, body: form });
  if (!uploaded.ok) throw new Error(`Upload failed: ${uploaded.status}`);
  state.mediaUrl = (await uploaded.json()).data.publicUrl;
  const posted = await fetch(`${base}/api/data/posts`, { method: 'POST', headers: { Cookie: cookie, 'X-Vibify-Request': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: user.id, image_url: state.mediaUrl, caption: 'Durable across backend restart' }) });
  if (!posted.ok) throw new Error(`Post failed: ${posted.status}`);
  state.postId = (await posted.json()).data[0].id; await fs.writeFile(file, JSON.stringify(state), { mode: 0o600 });
  console.log('Created and persisted a temporary verification account, session, post, and GridFS file.');
} else if (process.argv.includes('--verify')) {
  const state = JSON.parse(await fs.readFile(file, 'utf8'));
  const client = await MongoClient.connect(config.mongoUri); const db = client.db();
  try {
    const auth = await fetch(`${base}/api/auth/session`, { headers: { Cookie: state.cookie } });
    if (!auth.ok || (await auth.json()).user.id !== state.userId) throw new Error('Session did not survive restart');
    const post = await db.collection('posts').findOne({ id: state.postId, user_id: state.userId });
    if (post?.caption !== 'Durable across backend restart') throw new Error('Post did not survive restart');
    const media = await fetch(`${base}${state.mediaUrl}`, { headers: { Cookie: state.cookie } });
    if (!media.ok || (await media.arrayBuffer()).byteLength !== 68) throw new Error('Media did not survive restart');
    console.log('PASS: session, post, and GridFS bytes survived an actual backend process restart.');
  } finally {
    // Cleanup is restricted to the UUID created by --prepare and its exact test email.
    const user = await db.collection('users').findOne({ id: state.userId, email: `${state.name}@example.test` });
    if (user) {
      for (const table of ['posts', 'profiles', 'sessions']) await db.collection(table).deleteMany({ user_id: user.id });
      const bucket = new GridFSBucket(db, { bucketName: 'media' });
      for (const row of await db.collection('media.files').find({ 'metadata.owner': user.id }).toArray()) await bucket.delete(row._id);
      await db.collection('users').deleteOne({ id: user.id });
    }
    await client.close(); await fs.unlink(file);
  }
} else throw new Error('Use --prepare, restart the backend, then --verify');

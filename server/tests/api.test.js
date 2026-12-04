import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { connectDatabase, mongoose } from '../db.js';
import { createApp } from '../app.js';
import { ensureIndexes, User, Post, Message, Session, Reset, AiMessage } from '../models/index.js';
import { hash } from '../middleware/security.js';
import { checkIntegrity } from '../services/integrity.js';
import { once } from 'node:events';
const database = `vibify_test_${randomUUID().replaceAll('-', '')}`;
const uri = `mongodb://127.0.0.1:27017/${database}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const q = filters => `?q=${encodeURIComponent(JSON.stringify({ filters }))}`;
const resource = (table, filters = []) => `/api/data/${table}${q(filters)}`;
const write = (agent, method, url) => agent[method](url).set('X-Vibify-Request', '1');
test('MongoDB API integration, authorization, GridFS, and persistence', async t => {
  await connectDatabase(uri); await ensureIndexes();
  const app = createApp(); const alice = request.agent(app), bob = request.agent(app), outsider = request.agent(app);
  let a, b, c, post, mediaUrl, conversation, message, aliceCookie;
  try {
    await t.test('registration, bcrypt, session cookies, duplicates and CSRF', async () => {
      const signup = async (agent, name) => {
        const response = await write(agent, 'post', '/api/auth/register').send({ email: `${name}@example.test`, password: 'Verified-test-password-42', username: name, display_name: name }).expect(201);
        assert.match(response.headers['set-cookie'][0], /HttpOnly/); assert.match(response.headers['set-cookie'][0], /SameSite=Lax/);
        return response;
      };
      const ar = await signup(alice, 'alice'); a = ar.body.user; aliceCookie = ar.headers['set-cookie'][0].split(';')[0];
      b = (await signup(bob, 'bob')).body.user; c = (await signup(outsider, 'outsider')).body.user;
      const user = await User.findOne({ id: a.id }).select('+password_hash'); assert.match(user.password_hash, /^\$2[aby]\$12\$/);
      assert.equal((await Session.findOne({ user_id: a.id })).token_hash.length, 64);
      await alice.get('/api/auth/session').expect(200);
      await request(app).get('/api/auth/session').expect(401);
      await alice.post('/api/auth/register').send({}).expect(403);
      await write(alice, 'post', '/api/auth/login').set('Origin', 'https://attacker.invalid').send({}).expect(403);
      await write(alice, 'post', '/api/auth/register').send({ email: 'alice@example.test', password: 'Verified-test-password-42', username: 'duplicate', display_name: 'Duplicate' }).expect(409);
      await write(outsider, 'post', '/api/auth/login').send({ email: { $ne: null }, password: 'bad' }).expect(400);
      await write(outsider, 'post', '/api/auth/login').send({ email: 'alice@example.test', password: 'invalid' }).expect(401);
    });
    await t.test('profiles, privacy and literal search', async () => {
      await write(alice, 'patch', resource('profiles', [['user_id', 'eq', a.id]])).send({ bio: 'Persisted bio', is_private: true }).expect(200);
      await write(bob, 'patch', resource('profiles', [['user_id', 'eq', a.id]])).send({ bio: 'hijack' }).expect(403);
      await write(alice, 'patch', resource('profiles', [['user_id', 'eq', a.id]])).send({ password_hash: 'bad' }).expect(400);
      await write(alice, 'patch', resource('profiles', [['user_id', 'eq', a.id]])).send({ username: 'bob' }).expect(409);
      const result = await bob.get('/api/data/profiles?q=' + encodeURIComponent(JSON.stringify({ search: 'ALI' }))).expect(200); assert.equal(result.body.data[0].user_id, a.id);
      const literal = await bob.get('/api/data/profiles?q=' + encodeURIComponent(JSON.stringify({ search: '.*' }))).expect(200); assert.equal(literal.body.data.length, 0);
      await bob.get(resource('profiles', [['$where', 'eq', 'sleep(1)']])).expect(400);
      await bob.get(resource('profiles', [['user_id', 'eq', { $ne: null }]])).expect(400);
    });
    await t.test('real GridFS upload, media validation, private posts and ownership', async () => {
      const upload = await write(alice, 'post', '/api/media/posts').attach('file', png, { filename: 'pixel.png', contentType: 'image/png' }).expect(201); mediaUrl = upload.body.data.publicUrl;
      await write(alice, 'post', '/api/media/posts').attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'attack.png', contentType: 'image/png' }).expect(400);
      post = (await write(alice, 'post', resource('posts')).send({ user_id: a.id, image_url: mediaUrl, caption: 'Persistent test post' }).expect(201)).body.data[0];
      await write(bob, 'post', resource('posts')).send({ user_id: a.id, image_url: mediaUrl }).expect(403);
      assert.equal((await bob.get(resource('posts', [['id', 'eq', post.id]])).expect(200)).body.data.length, 0);
      await bob.get(mediaUrl).expect(404);
      await request(app).get(mediaUrl).expect(401);
      await alice.get(mediaUrl).expect(200).expect('Content-Type', /image\/png/);
      await alice.get(mediaUrl).set('Range', 'bytes=0-7').expect(206).expect('Content-Length', '8');
      await alice.get(mediaUrl).set('Range', 'bytes=99999-').expect(416);
      await write(alice, 'patch', resource('posts', [['id', 'eq', post.id]])).send({ caption: 'Edited persistent post' }).expect(200);
      assert.equal((await Post.findOne({ id: post.id })).caption, 'Edited persistent post');
    });
    await t.test('vibe approval, follow constraints and private visibility', async () => {
      await write(bob, 'post', resource('follows')).send({ follower_id: b.id, following_id: a.id }).expect(403);
      await write(bob, 'post', resource('follows')).send({ follower_id: b.id, following_id: b.id }).expect(400);
      const vibe = (await write(bob, 'post', resource('vibe_requests')).send({ from_user_id: b.id, to_user_id: a.id }).expect(201)).body.data[0];
      await write(bob, 'patch', resource('vibe_requests', [['id', 'eq', vibe.id]])).send({ status: 'accepted' }).expect(403);
      await write(alice, 'patch', resource('vibe_requests', [['id', 'eq', vibe.id]])).send({ status: 'accepted' }).expect(200);
      assert.equal((await bob.get(resource('posts', [['id', 'eq', post.id]])).expect(200)).body.data.length, 1);
      await bob.get(mediaUrl).expect(200);
      await write(bob, 'post', resource('follows')).send({ follower_id: b.id, following_id: a.id }).expect(201);
      await write(alice, 'post', resource('follows')).send({ follower_id: a.id, following_id: b.id }).expect(201);
      await write(bob, 'post', resource('follows')).send({ follower_id: b.id, following_id: a.id }).expect(409);
      await write(bob, 'patch', resource('posts', [['id', 'eq', post.id]])).send({ caption: 'hijack' }).expect(403);
      await write(bob, 'delete', resource('posts', [['id', 'eq', post.id]])).expect(403);
    });
    await t.test('likes, comments, replies, saved posts and pagination', async () => {
      await write(bob, 'post', resource('likes')).send({ user_id: b.id, post_id: post.id }).expect(201);
      await write(bob, 'post', resource('likes')).send({ user_id: b.id, post_id: post.id }).expect(409);
      await write(outsider, 'post', resource('likes')).send({ user_id: c.id, post_id: post.id }).expect(403);
      const comment = (await write(bob, 'post', resource('comments')).send({ user_id: b.id, post_id: post.id, text: 'A comment' }).expect(201)).body.data[0];
      await write(alice, 'post', resource('comments')).send({ user_id: a.id, post_id: post.id, parent_id: comment.id, text: 'A reply' }).expect(201);
      await write(alice, 'post', resource('comments')).send({ user_id: a.id, post_id: post.id, text: '' }).expect(400);
      await write(bob, 'post', resource('saved_posts')).send({ user_id: b.id, post_id: post.id }).expect(201);
      assert.equal((await alice.get(resource('saved_posts')).expect(200)).body.data.length, 0);
      const page = await alice.get('/api/data/comments?q=' + encodeURIComponent(JSON.stringify({ limit: 1, offset: 1, count: true }))).expect(200);
      assert.equal(page.body.count, 2); assert.equal(page.body.data.length, 1);
    });
    await t.test('conversations, message privacy, read receipts, media, typing and notification reads', async () => {
      const data = { user1_id: a.id, user2_id: b.id };
      conversation = (await write(alice, 'post', resource('conversations')).send(data).expect(201)).body.data[0];
      const second = (await write(bob, 'post', resource('conversations')).send(data).expect(201)).body.data[0]; assert.equal(second.id, conversation.id);
      await write(outsider, 'post', resource('messages')).send({ sender_id: c.id, conversation_id: conversation.id, content: 'intrusion' }).expect(403);
      message = (await write(alice, 'post', resource('messages')).send({ sender_id: a.id, conversation_id: conversation.id, content: 'Durable message' }).expect(201)).body.data[0];
      assert.equal((await outsider.get(resource('messages')).expect(200)).body.data.length, 0);
      await write(bob, 'patch', resource('messages', [['id', 'eq', message.id]])).send({ content: 'tamper' }).expect(400);
      await write(alice, 'patch', resource('messages', [['id', 'eq', message.id]])).send({ read_at: new Date().toISOString() }).expect(403);
      await write(bob, 'patch', resource('messages', [['id', 'eq', message.id]])).send({ read_at: new Date().toISOString() }).expect(200);
      const upload = await write(alice, 'post', '/api/media/chat-media').attach('file', png, 'photo.png').expect(201); const url = upload.body.data.publicUrl;
      await write(alice, 'post', resource('messages')).send({ sender_id: a.id, conversation_id: conversation.id, content: 'Photo', type: 'image', image_url: url }).expect(201);
      await bob.get(url).expect(200); await outsider.get(url).expect(404);
      await write(bob, 'post', `/api/realtime/typing/${conversation.id}`).expect(200);
      await write(outsider, 'post', `/api/realtime/typing/${conversation.id}`).expect(403);
      await write(alice, 'patch', resource('profiles', [['user_id', 'eq', a.id]])).send({ last_notifications_read_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }).expect(200);
      const presence = await bob.get('/api/realtime/presence').expect(200); assert(presence.body.data.some(p => p.user_id === a.id));
      await write(bob, 'delete', resource('messages', [['id', 'eq', message.id]])).expect(403);
    });
    await t.test('stories and per-user AI history; missing providers fail explicitly', async () => {
      const upload = await write(alice, 'post', '/api/media/stories').attach('file', png, 'story.png').expect(201);
      const story = (await write(alice, 'post', resource('stories')).send({ user_id: a.id, image_url: upload.body.data.publicUrl, caption: 'Today' }).expect(201)).body.data[0];
      assert.equal((await bob.get(resource('stories')).expect(200)).body.data.length, 1);
      assert.equal((await outsider.get(resource('stories')).expect(200)).body.data.length, 0);
      await write(alice, 'delete', resource('stories', [['id', 'eq', story.id]])).expect(200);
      await AiMessage.create({ user_id: a.id, role: 'user', content: 'Stored test history' });
      assert.equal((await bob.get('/api/chat').expect(200)).body.data.length, 0);
      assert.equal((await alice.get('/api/chat').expect(200)).body.data.length, 1);
      if (!process.env.GEMINI_API_KEY && !process.env.LOVABLE_API_KEY && !process.env.N8N_WEBHOOK_URL) await write(alice, 'post', '/api/chat').send({ messages: [{ role: 'user', content: 'Hello' }] }).expect(503);
      await write(alice, 'delete', '/api/chat').expect(200);
    });
    await t.test('authenticated SSE delivers messages and typing to participants only', async () => {
      const http = app.listen(0, '127.0.0.1'); await once(http, 'listening');
      const base = `http://127.0.0.1:${http.address().port}`;
      const abortA = new AbortController(), abortC = new AbortController();
      const loginC = await write(outsider, 'post', '/api/auth/login').send({ email: 'outsider@example.test', password: 'Verified-test-password-42' }).expect(200);
      const cookieC = loginC.headers['set-cookie'][0].split(';')[0];
      try {
        const [streamA, streamC] = await Promise.all([
          fetch(`${base}/api/realtime/events`, { headers: { Cookie: aliceCookie }, signal: abortA.signal }),
          fetch(`${base}/api/realtime/events`, { headers: { Cookie: cookieC }, signal: abortC.signal }),
        ]);
        assert.equal(streamA.status, 200); assert.equal(streamC.status, 200);
        let textA = '', textC = '';
        const read = async (stream, add) => { try { for await (const chunk of stream.body) add(Buffer.from(chunk).toString()); } catch { /* Aborted below after assertions. */ } };
        const reads = [read(streamA, value => { textA += value; }), read(streamC, value => { textC += value; })];
        const sent = await write(bob, 'post', resource('messages')).send({ sender_id: b.id, conversation_id: conversation.id, content: 'SSE private delivery' }).expect(201);
        await write(bob, 'post', `/api/realtime/typing/${conversation.id}`).expect(200);
        const deadline = Date.now() + 3000;
        while ((!textA.includes('SSE private delivery') || !textA.includes('"table":"typing"')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
        assert(textA.includes(sent.body.data[0].id)); assert(textA.includes('"table":"typing"'));
        assert(textA.includes('SSE private delivery')); assert(!textC.includes('SSE private delivery'));
        abortA.abort(); abortC.abort(); await Promise.all(reads);
      } finally { abortA.abort(); abortC.abort(); http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
    });
    await t.test('database reconnect and application recreation retain records and session', async () => {
      await mongoose.disconnect(); await request(app).get('/api/health').expect(503);
      await connectDatabase(uri);
      const recreated = createApp();
      await request(recreated).get('/api/auth/session').set('Cookie', aliceCookie).expect(200);
      assert.equal((await Post.findOne({ id: post.id })).caption, 'Edited persistent post');
      assert.equal((await Message.findOne({ id: message.id })).content, 'Durable message');
      assert.equal((await checkIntegrity()).valid, true);
    });
    await t.test('one-time password recovery revokes sessions and logout invalidates cookies', async () => {
      const token = 'a'.repeat(43); await Reset.create({ user_id: a.id, token_hash: hash(token), expires_at: new Date(Date.now() + 60000) });
      await write(request(app), 'post', '/api/auth/reset-password').send({ token, password: 'Recovered-password-42' }).expect(200);
      await alice.get('/api/auth/session').expect(401);
      await write(request(app), 'post', '/api/auth/reset-password').send({ token, password: 'Recovered-password-43' }).expect(400);
      await write(alice, 'post', '/api/auth/login').send({ email: 'alice@example.test', password: 'Recovered-password-42' }).expect(200);
      await write(alice, 'delete', resource('posts', [['id', 'eq', post.id]])).expect(200);
      for (const table of ['likes', 'comments', 'saved_posts']) assert.equal(await mongoose.connection.db.collection(table).countDocuments({ post_id: post.id }), 0);
      await write(alice, 'post', '/api/auth/logout').expect(200); await alice.get('/api/auth/session').expect(401);
    });
  } finally {
    assert.equal(mongoose.connection.name, database); assert(database.startsWith('vibify_test_'));
    await mongoose.connection.dropDatabase(); await mongoose.disconnect();
  }
});

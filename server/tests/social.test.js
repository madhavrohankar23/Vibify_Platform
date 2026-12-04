import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import request from 'supertest';
import { io } from 'socket.io-client';
import { connectDatabase, mongoose } from '../db.js';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { User, Profile, Post, Story, Message, ensureIndexes } from '../models/index.js';
import { StoryCleanup, StoryView, StoryReply, StoryReaction, AnalyticsEvent, DiscoveryCache, Embedding, LiveEvent, Notification } from '../models/social.js';
import { upgradeV2 } from '../scripts/upgrade-v2.js';
import { attachSockets } from '../sockets.js';
import { cleanupStories } from '../services/stories.js';
import { embedText } from '../services/embeddings.js';
import { socialConfig, cosine, searchTokens } from '../services/social-config.js';
import { trendingPipeline } from '../services/trending.js';
process.env.EMBEDDINGS_ENABLED = 'false';
const dbName = `vibify_v2_test_${randomUUID().replaceAll('-', '')}`, uri = `mongodb://127.0.0.1:27017/${dbName}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const resource = (name, filters = []) => `/api/data/${name}?q=${encodeURIComponent(JSON.stringify({ filters }))}`;
const mutate = (agent, method, path) => agent[method](path).set('X-Vibify-Request', '1');
const emit = (socket, name, payload) => new Promise((resolve, reject) => socket.timeout(6000).emit(name, payload, (error, result) => error ? reject(error) : resolve(result)));
const event = (socket, name, predicate = () => true) => new Promise((resolve, reject) => { const timer = setTimeout(() => { socket.off(name, handler); reject(new Error(`No ${name} event`)); }, 7000); const handler = data => { if (predicate(data)) { clearTimeout(timer); socket.off(name, handler); resolve(data); } }; socket.on(name, handler); });

test('Vibify 2.0 real MongoDB module integration', { timeout: 180000 }, async t => {
  await connectDatabase(uri); await ensureIndexes();
  const server = createApp().listen(0, '127.0.0.1'); await once(server, 'listening');
  const live = attachSockets(server), url = `http://127.0.0.1:${server.address().port}`;
  const alice = request.agent(server), bob = request.agent(server), eve = request.agent(server), sockets = [];
  const makeSocket = async cookie => { const socket = io(url, { transports: ['websocket'], extraHeaders: { Origin: config.origin, Cookie: cookie }, reconnection: false }); sockets.push(socket); await once(socket, 'connect'); return socket; };
  let a, b, e, ac, bc, ec, imageUrl, post, story, conv, sa, sb, se, message;
  try {
    const signup = async (agent, name) => { const r = await mutate(agent, 'post', '/api/auth/register').send({ email: `${name}@example.test`, password: 'Vibify-v2-test-password-42', username: name, display_name: name }).expect(201); return [r.body.user.id, r.headers['set-cookie'][0].split(';')[0]]; };
    [a, ac] = await signup(alice, 'astronaut'); [b, bc] = await signup(bob, 'botanist'); [e, ec] = await signup(eve, 'outsider');
    await t.test('idempotent upgrade preserves records, identifiers, and timestamps', async () => {
      const before = await Profile.find().lean(); await upgradeV2(); await upgradeV2();
      assert.equal(await User.countDocuments(), 3); assert.equal(await Profile.countDocuments(), 3);
      for (const row of before) assert.equal(+(await Profile.findOne({ id: row.id })).created_at, +row.created_at);
      const index = (await Story.collection.indexes()).find(i => i.key.expires_at === 1); assert.equal(index.expireAfterSeconds, 0);
    });
    await t.test('preferences, keyword/prefix/skills search and cold-start recommendations', async () => {
      await mutate(alice, 'patch', resource('profiles', [['user_id', 'eq', a]])).send({ bio: 'React developer exploring space', interests: ['space', 'technology'], skills: ['React', 'JavaScript'] }).expect(200);
      const found = await bob.get('/api/v2/search?q=astro&type=people&semantic=false').expect(200); assert.equal(found.body.entries[0].id, a);
      assert.equal((await bob.get('/api/v2/search?q=React&type=skills&semantic=false')).body.entries[0].id, a);
      const cold = await eve.get('/api/v2/match').expect(200); assert.equal(cold.body.meta.cold_start, true); assert.equal(cold.body.entries.length, 2);
      await bob.get('/api/v2/search?q%5B%24ne%5D=x').expect(400);
      await mutate(alice, 'patch', resource('profiles', [['user_id', 'eq', a]])).send({ interests: Array(21).fill('x') }).expect(400);
    });
    await t.test('owned media and post discovery use actual MongoDB records', async () => {
      imageUrl = (await mutate(alice, 'post', '/api/media/posts').attach('file', png, { filename: 'space.png', contentType: 'image/png' }).expect(201)).body.data.publicUrl;
      post = (await mutate(alice, 'post', resource('posts')).send({ user_id: a, image_url: imageUrl, caption: 'React rockets exploring #space and #technology', category: 'technology' }).expect(201)).body.data[0];
      assert.equal((await bob.get('/api/v2/search?q=space&type=hashtags&semantic=false')).body.entries[0].id, post.id);
      await mutate(bob, 'post', '/api/v2/search/history').send({ query: 'space' }).expect(200);
      assert.equal((await alice.get('/api/v2/search/history')).body.data.length, 0);
      await mutate(bob, 'delete', '/api/v2/search/history').expect(200); assert.equal((await bob.get('/api/v2/search/history')).body.data.length, 0);
    });
    await t.test('hybrid semantic ranking uses persisted vectors; provider failure has a working keyword fallback', async () => {
      const q = 'celestial journeys', hash = createHash('sha256').update(`${b}:${q}`).digest('hex'), vector = [1, 0, 0];
      await Embedding.updateOne({ resource_type: 'post', resource_id: post.id, model: socialConfig.embeddingModel, version: socialConfig.embeddingVersion }, { $set: { vector, status: 'ready', source_hash: 'test-vector', owner_id: a } }, { upsert: true });
      await Embedding.create({ resource_type: 'query', resource_id: hash, owner_id: b, source_hash: hash, model: socialConfig.embeddingModel, version: socialConfig.embeddingVersion, vector, status: 'ready', expires_at: new Date(Date.now() + 60000) });
      const semantic = await bob.get(`/api/v2/search?q=${encodeURIComponent(q)}&type=posts`).expect(200); assert.equal(semantic.body.meta.mode, 'hybrid'); assert.equal(semantic.body.entries[0].id, post.id);
      const key = process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY = 'isolated-test-only'; process.env.EMBEDDINGS_ENABLED = 'true';
      try { assert.equal(await embedText('hello', { fetchImpl: async () => new Response('{}', { status: 503 }) }), null); } finally { process.env.EMBEDDINGS_ENABLED = 'false'; if (key) process.env.GEMINI_API_KEY = key; else delete process.env.GEMINI_API_KEY; }
      const fallback = await bob.get('/api/v2/search?q=rockets&type=posts').expect(200); assert.equal(fallback.body.meta.mode, 'keyword'); assert.equal(fallback.body.entries[0].id, post.id);
      assert.equal(cosine([1, 0], [1, 0]), 1); assert.equal(cosine([0, 0], [1, 0]), 0);
    });
    await t.test('recommendation preferences and feedback persist and affect results', async () => {
      await mutate(bob, 'patch', resource('profiles', [['user_id', 'eq', b]])).send({ interests: ['space'], skills: ['React'] }).expect(200);
      const r = await bob.get('/api/v2/match?type=posts').expect(200); assert.equal(r.body.entries[0].id, post.id); assert.match(r.body.entries[0].reason, /space/);
      await mutate(bob, 'post', '/api/v2/match/feedback').send({ resource_id: post.id, resource_type: 'post' }).expect(200);
      assert.equal((await bob.get('/api/v2/match?type=posts')).body.entries.length, 0);
      await mutate(bob, 'delete', '/api/v2/match/feedback').expect(200); assert.equal((await bob.get('/api/v2/match?type=posts')).body.entries.length, 1);
      await mutate(bob, 'patch', resource('profiles', [['user_id', 'eq', b]])).send({ personalization: false }).expect(200); assert.equal((await bob.get('/api/v2/match')).body.meta.personalized, false);
    });
    await t.test('unique engagement, deterministic time-decay ranking, category and date filters', async () => {
      await mutate(bob, 'post', resource('likes')).send({ user_id: b, post_id: post.id }).expect(201);
      await mutate(bob, 'post', resource('likes')).send({ user_id: b, post_id: post.id }).expect(409);
      for (const text of ['great', 'still great']) await mutate(bob, 'post', resource('comments')).send({ user_id: b, post_id: post.id, text }).expect(201);
      await mutate(bob, 'post', resource('saved_posts')).send({ user_id: b, post_id: post.id }).expect(201);
      for (let i = 0; i < 2; i++) await mutate(bob, 'post', `/api/v2/posts/${post.id}/share`).send({}).expect(200);
      const now = new Date(); await Post.collection.updateOne({ id: post.id }, { $set: { created_at: new Date(+now - 3600000) } });
      const [ranking] = await Post.aggregate(await trendingPipeline(b, 7, 'technology', false, now));
      assert.equal(ranking.likes, 1); assert.equal(ranking.comments, 1); assert.equal(ranking.shares, 1); assert.equal(ranking.saved_posts, 1);
      assert.ok(Math.abs(ranking.baselineScore - 13 / 3 ** 1.5) < .000001);
      assert.equal((await bob.get('/api/v2/trends?category=technology')).body.entries[0].id, post.id); assert.equal((await bob.get('/api/v2/trends?category=food')).body.entries.length, 0);
    });
    await t.test('analytics persist, deduplicate, exclude own/bot events and enforce owner privacy', async () => {
      for (let i = 0; i < 3; i++) await mutate(bob, 'post', '/api/v2/track').send({ type: 'impression', resource_id: post.id }).expect(200);
      await mutate(alice, 'post', '/api/v2/track').send({ type: 'impression', resource_id: post.id }).expect(200);
      await mutate(eve, 'post', '/api/v2/track').set('User-Agent', 'TestCrawlerBot').send({ type: 'impression', resource_id: post.id }).expect(200);
      await mutate(bob, 'post', '/api/v2/track').send({ type: 'profile_view', resource_id: a }).expect(200);
      const pulse = (await alice.get('/api/v2/pulse?days=7').expect(200)).body;
      assert.equal(pulse.metrics.impressions, 1); assert.equal(pulse.metrics.reach, 1); assert.equal(pulse.metrics.comments, 1); assert.equal(pulse.metrics.interactions, 4); assert.equal(pulse.daily.length, 7); assert.equal(pulse.metrics.profileViews, 1);
      assert.equal(await AnalyticsEvent.countDocuments({ owner_id: a, event_type: 'impression' }), 1);
      await bob.get(`/api/v2/pulse/${a}`).expect(403); await alice.get('/api/v2/pulse?days=99').expect(400);
      const other = (await bob.get('/api/v2/pulse')).body; assert.equal(other.metrics.impressions, 0);
    });
    await t.test('story text/image creation, views, completion, reactions, replies and owner-only activity', async () => {
      story = (await mutate(alice, 'post', resource('stories')).send({ user_id: a, media_type: 'text', caption: 'Space story', visibility: 'public' }).expect(201)).body.data[0];
      assert.ok(Math.abs(+new Date(story.expires_at) - Date.now() - 86400000) < 5000);
      await mutate(bob, 'post', `/api/v2/stories/${story.id}/view`).send({}).expect(200);
      await mutate(bob, 'post', `/api/v2/stories/${story.id}/view`).send({ completed: true }).expect(200);
      assert.equal(await AnalyticsEvent.countDocuments({ event_type: 'story_complete' }), 0);
      await StoryView.updateOne({ story_id: story.id, user_id: b }, { created_at: new Date(Date.now() - 5000) }, { timestamps: false });
      await mutate(bob, 'post', `/api/v2/stories/${story.id}/view`).send({ completed: true }).expect(200);
      for (const reaction of ['🔥', '💛']) await mutate(bob, 'post', `/api/v2/stories/${story.id}/reaction`).send({ reaction }).expect(200);
      const reply = { text: 'Great story!', request_id: randomUUID() };
      for (let i = 0; i < 2; i++) await mutate(bob, 'post', `/api/v2/stories/${story.id}/replies`).send(reply).expect(201);
      assert.equal(await StoryView.countDocuments(), 1); assert.equal(await StoryReaction.countDocuments(), 1); assert.equal(await StoryReply.countDocuments(), 1);
      const activity = (await alice.get(`/api/v2/stories/${story.id}/activity`).expect(200)).body; assert.equal(activity.count, 1); assert.equal(activity.replies[0].text, reply.text);
      await bob.get(`/api/v2/stories/${story.id}/activity`).expect(403);
      assert.equal((await bob.get('/api/v2/stories')).body.groups.find(g => g.user_id === a).hasUnviewed, false);
    });
    await t.test('story expiry immediately denies reads and reliably cleans GridFS after TTL deletion', async () => {
      const media = (await mutate(alice, 'post', '/api/media/stories').attach('file', png, { filename: 'story.png', contentType: 'image/png' }).expect(201)).body.data.publicUrl;
      const image = (await mutate(alice, 'post', resource('stories')).send({ user_id: a, media_type: 'image', image_url: media }).expect(201)).body.data[0];
      await Story.updateOne({ id: image.id }, { expires_at: new Date(Date.now() - 1000) });
      await bob.get(`/api/v2/stories/${image.id}`).expect(404);
      // MongoDB's TTL monitor may remove the story before the cleanup worker runs.
      await Story.deleteOne({ id: image.id }); await StoryCleanup.updateOne({ story_id: image.id }, { due_at: new Date(Date.now() - 1000) }); await cleanupStories();
      await alice.get(media).expect(404); assert.equal(await StoryCleanup.countDocuments({ story_id: image.id }), 0);
      assert.ok(await mongoose.connection.db.collection('media.files').findOne({ 'metadata.bucket': 'posts' }));
    });
    await t.test('the actual MongoDB TTL monitor expires a story without the application worker', async () => {
      const expired = await Story.create({ user_id: a, media_type: 'text', caption: 'Isolated TTL verification', expires_at: new Date(Date.now() - 1000) });
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline && await Story.exists({ id: expired.id })) await new Promise(resolve => setTimeout(resolve, 1000));
      assert.equal(await Story.exists({ id: expired.id }), null);
    });
    await t.test('private/follower-only stories, cached search privacy and bilateral blocks', async () => {
      const restricted = (await mutate(alice, 'post', resource('stories')).send({ user_id: a, media_type: 'text', caption: 'For followers', visibility: 'followers' }).expect(201)).body.data[0];
      await bob.get(`/api/v2/stories/${restricted.id}`).expect(404);
      await mutate(alice, 'patch', resource('profiles', [['user_id', 'eq', a]])).send({ is_private: true }).expect(200);
      assert.equal((await bob.get('/api/v2/search?q=space&type=hashtags&semantic=false')).body.entries.length, 0);
      assert.equal((await bob.get('/api/v2/trends?category=technology')).body.entries.length, 0); await bob.get(imageUrl).expect(404);
      await mutate(alice, 'patch', resource('profiles', [['user_id', 'eq', a]])).send({ is_private: false }).expect(200);
      await mutate(bob, 'post', `/api/v2/blocks/${a}`).send({}).expect(200);
      assert.equal((await bob.get('/api/v2/search?q=astro&type=people&semantic=false')).body.entries.length, 0);
      await mutate(alice, 'post', resource('follows')).send({ follower_id: a, following_id: b }).expect(403);
      await mutate(bob, 'delete', `/api/v2/blocks/${a}`).expect(200);
    });
    await t.test('authenticated socket rooms reject outsiders and deliver typing, messages and receipts', async () => {
      const bad = io(url, { transports: ['websocket'], extraHeaders: { Origin: config.origin }, reconnection: false }); sockets.push(bad); await once(bad, 'connect_error');
      for (const [agent, from, to] of [[alice, a, b], [bob, b, a]]) await mutate(agent, 'post', resource('follows')).send({ follower_id: from, following_id: to }).expect(201);
      conv = (await mutate(alice, 'post', resource('conversations')).send({ user1_id: a, user2_id: b }).expect(201)).body.data[0];
      sa = await makeSocket(ac); sb = await makeSocket(bc); se = await makeSocket(ec);
      assert.equal((await emit(se, 'conversation:join', { conversation_id: conv.id })).ok, false);
      for (const socket of [sa, sb]) assert.equal((await emit(socket, 'conversation:join', { conversation_id: conv.id })).ok, true);
      const typing = event(sb, 'change', data => data.table === 'typing'); await emit(sa, 'typing:start', { conversation_id: conv.id }); assert.equal((await typing).new.user_id, a);
      const incoming = event(sb, 'message:received'); const sent = await emit(sa, 'message:send', { conversation_id: conv.id, request_id: randomUUID(), content: 'A real live message' }); assert.equal(sent.ok, true); message = sent.data; assert.equal((await incoming).new.id, message.id);
      const delivered = event(sa, 'message:delivered'); await emit(sb, 'message:delivered', { conversation_id: conv.id, ids: [message.id] }); await delivered;
      const read = event(sa, 'message:read'); await emit(sb, 'message:read', { conversation_id: conv.id, ids: [message.id] }); await read;
      assert.ok((await Message.findOne({ id: message.id })).read_at);
      assert.equal((await emit(se, 'message:send', { conversation_id: conv.id, content: 'unauthorized' })).ok, false);
      assert.equal((await emit(sa, 'message:send', { conversation_id: conv.id, content: 'bad', sender_id: e })).ok, false);
    });
    await t.test('socket retry, missed-event replay, persisted notifications, and session revocation', async () => {
      const requestId = randomUUID(), payload = { conversation_id: conv.id, request_id: requestId, content: 'Idempotent message' };
      const first = await emit(sa, 'message:send', payload), again = await emit(sa, 'message:send', payload); assert.equal(first.data.id, again.data.id); assert.equal(await Message.countDocuments({ request_id: requestId }), 1);
      assert.equal((await emit(sa, 'message:send', { ...payload, content: 'changed' })).ok, false);
      const sync = (await emit(sb, 'sync', {})).data; sb.disconnect();
      const missed = await emit(sa, 'message:send', { conversation_id: conv.id, request_id: randomUUID(), content: 'While you were away' });
      sb = await makeSocket(bc); const replay = (await emit(sb, 'sync', { cursor: sync.cursor })).data; assert.ok(replay.events.some(e => e.new.id === missed.data.id));
      assert.ok((await bob.get('/api/v2/notifications')).body.unread > 0); await mutate(bob, 'post', '/api/v2/notifications/read').send({}).expect(200); assert.equal((await bob.get('/api/v2/notifications')).body.unread, 0);
      assert.equal((await emit(se, 'sync', {})).data.events.some(e => e.table === 'messages'), false);
      await mutate(bob, 'post', `/api/v2/blocks/${a}`).send({}).expect(200); assert.equal((await emit(sa, 'message:send', { conversation_id: conv.id, content: 'blocked' })).ok, false);
      await mutate(bob, 'delete', `/api/v2/blocks/${a}`).expect(200);
      await mutate(bob, 'post', '/api/auth/logout').send({}).expect(200); assert.equal((await emit(sb, 'sync', {})).ok, false);
    });
    await t.test('bounded pagination and indexed candidate retrieval on 1,000 actual test documents', async () => {
      await Post.insertMany(Array.from({ length: 1000 }, (_, i) => ({ user_id: a, image_url: imageUrl, caption: `Astronomy sample ${i}`, search_tokens: searchTokens(`Astronomy sample ${i}`), category: 'technology', owner_private: false, created_at: new Date(Date.now() - i * 1000) })));
      await DiscoveryCache.deleteMany({ user_id: e });
      const first = (await eve.get('/api/v2/trends?days=1').expect(200)).body; assert.equal(first.entries.length, 20); assert.ok(first.next_cursor);
      const second = (await eve.get(`/api/v2/trends?days=1&cursor=${encodeURIComponent(first.next_cursor)}`).expect(200)).body; assert.equal(second.entries.length, 20); assert.ok(second.entries.every(row => !first.entries.some(p => p.id === row.id)));
      await alice.get(`/api/v2/trends?days=1&cursor=${encodeURIComponent(first.next_cursor)}`).expect(409);
      const explain = await Post.find({ search_tokens: 'astronomy', owner_private: false }).sort({ created_at: -1 }).limit(100).explain('executionStats');
      assert.match(JSON.stringify(explain.queryPlanner.winningPlan), /IXSCAN/); assert.equal(explain.executionStats.nReturned, 100);
      console.log(JSON.stringify({ query: 'indexed-discovery-1000-documents', returned: explain.executionStats.nReturned, examined: explain.executionStats.totalDocsExamined, millis: explain.executionStats.executionTimeMillis }));
    });
    await t.test('persisted module records survive MongoDB client reconnection and app recreation', async () => {
      const counts = { messages: await Message.countDocuments(), stories: await Story.countDocuments(), notifications: await Notification.countDocuments(), events: await LiveEvent.countDocuments() };
      sockets.forEach(s => s.disconnect()); await live.close();
      await mongoose.disconnect(); await connectDatabase(uri);
      assert.equal(await Message.countDocuments(), counts.messages); assert.equal(await Story.countDocuments(), counts.stories); assert.equal(await Notification.countDocuments(), counts.notifications); assert.equal(await LiveEvent.countDocuments(), counts.events);
      await request(createApp()).get('/api/auth/session').set('Cookie', ac).expect(200);
    });
  } finally {
    sockets.forEach(s => s.disconnect()); await live.close(); server.close();
    if (mongoose.connection.name === dbName && dbName.startsWith('vibify_v2_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import request from 'supertest';
import { generateAnswer, getAiProvider, SYSTEM_PROMPT } from '../services/ai.js';
import { connectDatabase, mongoose } from '../db.js';
import { AiMessage, AiTurn, User, Session, ensureIndexes } from '../models/index.js';
import { createApp } from '../app.js';
import { hash } from '../middleware/security.js';

const provider = { kind: 'gemini', url: 'https://provider.invalid', key: 'test-only', model: 'test-only' };
const collect = async generator => { let text = ''; for await (const part of generator) text += part; return text; };
const sse = content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\r\n\r\n`;
const fakeResponse = text => {
  const bytes = new TextEncoder().encode(text);
  // Split through every boundary, including multi-byte Unicode.
  return new Response(new ReadableStream({ start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  } }));
};
const generate = (text, extra = {}) => collect(generateAnswer({ provider, messages: [], userId: 'test', signal: new AbortController().signal,
  fetchImpl: async () => fakeResponse(text), ...extra }));

test('provider selection is server-only and requires real configuration', () => {
  assert.equal(getAiProvider({}), null);
  assert.equal(getAiProvider({ GEMINI_API_KEY: '  ' }), null);
  assert.equal(getAiProvider({ GEMINI_API_KEY: 'key', AI_MODEL: 'chosen' }).model, 'chosen');
  assert.equal(getAiProvider({ GEMINI_API_KEY: 'key', N8N_WEBHOOK_URL: 'http://127.0.0.1/workflow' }).kind, 'n8n');
  assert.match(SYSTEM_PROMPT, /general-purpose/); assert.match(SYSTEM_PROMPT, /not restricted/);
});
test('provider streams fragmented UTF-8, CRLF, comments and a final frame without newline', async () => {
  assert.equal(await generate(':keepalive\r\n\r\n' + sse('Hey 👋 ') + sse('let’s code!') + 'data: [DONE]'), 'Hey 👋 let’s code!');
});
test('provider rejects malformed, interrupted, oversized and explicitly failed answers', async () => {
  await assert.rejects(generate('data: invalid\n\n'), /interrupted/);
  await assert.rejects(generate(sse('partial')), /interrupted/);
  await assert.rejects(generate('data: {"error":{"message":"secret upstream payload"}}\n\n'), /could not finish/);
  await assert.rejects(generate(sse('x'.repeat(40001)) + 'data: [DONE]'), /too long/);
  await assert.rejects(generate('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n'), /shorter/);
});
test('provider sends system instructions and does not leak failed provider bodies', async () => {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: 'Explain recursion' }];
  await assert.rejects(generate('', { messages, fetchImpl: async (url, options) => {
    assert.equal(url, provider.url); assert.deepEqual(JSON.parse(options.body).messages, messages);
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    return new Response('secret upstream credential detail', { status: 401 });
  } }), error => error.status === 502 && !error.message.includes('secret'));
  await assert.rejects(generate('', { fetchImpl: async () => new Response('', { status: 429 }) }), error => error.status === 429);
});

test('AI API stores complete turns in MongoDB, preserves history, retries safely and enforces ownership', async t => {
  const database = `vibify_ai_test_${randomUUID().replaceAll('-', '')}`;
  const uri = `mongodb://127.0.0.1:27017/${database}`;
  const savedEnv = Object.fromEntries(['GEMINI_API_KEY', 'LOVABLE_API_KEY', 'N8N_WEBHOOK_URL', 'N8N_WEBHOOK_TOKEN'].map(key => [key, process.env[key]]));
  for (const key of Object.keys(savedEnv)) delete process.env[key];
  const calls = []; let reply = { output: 'Fixture answer: **recursion** repeats a smaller problem.' }, hold;
  const upstream = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    calls.push(JSON.parse(body));
    if (hold) await hold;
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(reply));
  }).listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  try {
    await connectDatabase(uri); await ensureIndexes();
    const app = createApp();
    const alice = await User.create({ email: 'alice@example.test' });
    const bob = await User.create({ email: 'bob@example.test' });
    const token = randomUUID();
    await Session.create({ user_id: alice.id, token_hash: hash(token), expires_at: new Date(Date.now() + 60000) });
    const api = (method, body) => request(app)[method]('/api/chat').set('Cookie', `vibify_session=${token}`).set('X-Vibify-Request', '1').send(body);
    await AiMessage.create({ user_id: alice.id, role: 'user', content: 'My name is Alice.' });
    await AiMessage.create({ user_id: bob.id, role: 'user', content: 'Bob private content.' });
    await t.test('unauthenticated, injection, empty and missing-provider requests fail without saving', async () => {
      await request(app).get('/api/chat').expect(401);
      await api('post', { message: { $ne: null } }).expect(400);
      await api('post', { message: '  ' }).expect(400);
      assert.equal((await api('get').expect(200)).body.configured, false);
      await api('post', { message: 'Explain recursion' }).expect(503);
      assert.equal(await AiTurn.countDocuments(), 0);
    });
    process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${upstream.address().port}`;
    const requestId = randomUUID();
    await t.test('a general question is sent with trusted history and saved as one atomic exchange', async () => {
      const result = await api('post', { message: 'Explain recursion', request_id: requestId }).expect(200);
      assert.match(result.text, /"type":"delta"/); assert.match(result.text, /"type":"complete"/);
      assert.equal(await AiTurn.countDocuments({ user_id: alice.id }), 1);
      const payload = calls.at(-1);
      assert.equal(payload.systemPrompt, SYSTEM_PROMPT); assert.equal(payload.messages[0].content, SYSTEM_PROMPT);
      assert.equal(payload.messages.at(-1).content, 'Explain recursion');
      assert(payload.messages.some(row => row.content === 'My name is Alice.'));
      assert(!JSON.stringify(payload).includes('Bob private'));
    });
    await t.test('retrying a committed request does not call the provider or duplicate data', async () => {
      const count = calls.length;
      await api('post', { message: 'Explain recursion', request_id: requestId }).expect(200);
      assert.equal(calls.length, count); assert.equal(await AiTurn.countDocuments(), 1);
      await api('post', { message: 'Different question', request_id: requestId }).expect(409);
    });
    await t.test('empty provider replies fail without inserting half a conversation', async () => {
      reply = { output: '' };
      await api('post', { message: 'Try again' }).expect(502);
      assert.equal(await AiTurn.countDocuments(), 1);
      assert.equal(await AiMessage.countDocuments({ user_id: alice.id }), 1);
    });
    await t.test('concurrent sends and clearing while a reply is active are rejected', async () => {
      reply = [{ text: 'Fixture follow-up.' }];
      let release; hold = new Promise(resolve => { release = resolve; });
      const count = calls.length;
      const pending = api('post', { message: 'Give an example' }).then(value => value);
      for (let attempt = 0; calls.length === count && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
      try {
        assert.equal(calls.length, count + 1);
        await api('post', { message: 'Concurrent' }).expect(409);
        await api('delete').expect(409);
      } finally { hold = null; release(); }
      assert.equal((await pending).status, 200);
    });
    await t.test('a database write failure sends a stream error without saving a partial turn', async t => {
      const stub = t.mock.method(AiTurn, 'create', async () => { throw new Error('Simulated database write failure'); });
      try {
        const result = await api('post', { message: 'Test storage interruption' }).expect(200);
        assert.match(result.text, /"type":"error"/); assert.doesNotMatch(result.text, /"type":"complete"/);
        assert.equal(await AiTurn.countDocuments(), 2);
      } finally { stub.mock.restore(); }
    });
    await t.test('disconnect cancels an upstream request, saves nothing, and releases the user lock', async () => {
      let release; hold = new Promise(resolve => { release = resolve; });
      const http = app.listen(0, '127.0.0.1'); await once(http, 'listening');
      const controller = new AbortController(), count = calls.length;
      const interrupted = fetch(`http://127.0.0.1:${http.address().port}/api/chat`, {
        method: 'POST', signal: controller.signal,
        headers: { Cookie: `vibify_session=${token}`, 'X-Vibify-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Cancel this question' }),
      }).catch(error => error);
      try {
        for (let attempt = 0; calls.length === count && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
        assert.equal(calls.length, count + 1); controller.abort();
        assert.equal((await interrupted).name, 'AbortError');
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(await AiTurn.countDocuments(), 2);
        hold = null; release();
        await api('post', { message: 'A fresh request after stopping' }).expect(200);
      } finally {
        controller.abort(); hold = null; release();
        http.closeAllConnections(); await new Promise(resolve => http.close(resolve));
      }
    });
    await t.test('history survives a database reconnection and clearing keeps another user private', async () => {
      await mongoose.disconnect(); await connectDatabase(uri);
      const rows = (await request(createApp()).get('/api/chat').set('Cookie', `vibify_session=${token}`).expect(200)).body.data;
      assert.equal(rows.length, 7); assert.equal(rows.at(-1).content, 'Fixture follow-up.');
      await api('delete').expect(200);
      assert.equal(await AiTurn.countDocuments({ user_id: alice.id }), 0);
      assert.equal(await AiMessage.countDocuments({ user_id: alice.id }), 0);
      assert.equal(await AiMessage.countDocuments({ user_id: bob.id }), 1);
    });
  } finally {
    upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve));
    if (mongoose.connection.name === database) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { AiMessage, AiTurn, serialize } from '../models/index.js';
import { fail } from '../middleware/security.js';
import { generateAnswer, getAiProvider, SYSTEM_PROMPT } from '../services/ai.js';

export const chatRouter = Router();
// Transient coordination only; completed conversation data lives in MongoDB.
const busyUsers = new Set();
const inputSchema = z.union([
  z.object({ message: z.string().trim().min(1).max(10000), request_id: z.uuid().optional() }).strict(),
  z.object({ messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(40000) }).strict()).min(1).max(200) }).strict(),
]);
const expandTurn = turn => [
  { id: `${turn.id}:user`, role: 'user', content: turn.question, created_at: turn.created_at },
  { id: `${turn.id}:assistant`, role: 'assistant', content: turn.answer, created_at: turn.created_at },
];
async function history(userId) {
  const [legacy, turns] = await Promise.all([
    AiMessage.find({ user_id: userId }).sort({ created_at: -1, _id: -1 }).limit(200).lean(),
    AiTurn.find({ user_id: userId }).sort({ created_at: -1, _id: -1 }).limit(100).lean(),
  ]);
  return [...legacy.map(row => ({ date: row.created_at, id: row._id, messages: [serialize(row)] })),
    ...turns.map(row => ({ date: row.created_at, id: row._id, messages: expandTurn(row) }))]
    .sort((a, b) => +a.date - +b.date || String(a.id).localeCompare(String(b.id)))
    .flatMap(row => row.messages).slice(-200);
}
chatRouter.get('/', async (req, res) => res.json({ data: await history(req.user.id), configured: !!getAiProvider() }));
chatRouter.delete('/', async (req, res) => {
  if (busyUsers.has(req.user.id)) throw fail(409, 'Please wait for the current reply to finish.');
  busyUsers.add(req.user.id);
  try {
    await AiTurn.deleteMany({ user_id: req.user.id });
    await AiMessage.deleteMany({ user_id: req.user.id });
    res.json({ ok: true });
  } finally { busyUsers.delete(req.user.id); }
});
chatRouter.post('/', rateLimit({ windowMs: 60000, limit: 12, keyGenerator: req => req.user.id,
  standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'You are sending messages quickly. Please wait a minute and try again.' },
}), async (req, res) => {
  const input = inputSchema.parse(req.body);
  const last = 'message' in input ? { role: 'user', content: input.message } : input.messages.at(-1);
  if (last.role !== 'user' || !last.content.trim() || last.content.length > 10000) throw fail(400, 'A user message of up to 10,000 characters is required.');
  if (busyUsers.has(req.user.id)) throw fail(409, 'A reply is already in progress. Please wait a moment.');
  busyUsers.add(req.user.id);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('timeout')), 120000);
  const disconnect = () => { if (!res.writableEnded) controller.abort(new Error('disconnected')); };
  res.on('close', disconnect);
  const send = data => {
    if (res.destroyed) return;
    if (!res.headersSent) res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
  try {
    const requestId = 'request_id' in input && input.request_id || randomUUID();
    const existing = await AiTurn.findOne({ user_id: req.user.id, request_id: requestId }).lean();
    if (existing) {
      if (existing.question !== last.content.trim()) throw fail(409, 'This request was already used for a different question.');
      send({ type: 'complete', messages: expandTurn(existing) }); res.end(); return;
    }
    const provider = getAiProvider();
    if (!provider) throw fail(503, 'Vibify AI is not connected yet. The app owner needs to connect an AI provider before replies are available.');
    const previous = (await history(req.user.id)).slice(-40);
    while (previous.length && previous.reduce((size, row) => size + row.content.length, 0) > 60000) previous.shift();
    while (previous[0]?.role === 'assistant') previous.shift();
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...previous.map(({ role, content }) => ({ role, content })), last];
    let answer = '';
    for await (const content of generateAnswer({ provider, messages, userId: req.user.id, signal: controller.signal })) {
      controller.signal.throwIfAborted(); answer += content; send({ type: 'delta', content });
    }
    controller.signal.throwIfAborted();
    if (!answer.trim()) throw fail(502, 'The AI service returned an empty reply. Please try again.');
    const turn = await AiTurn.create({ user_id: req.user.id, request_id: requestId, question: last.content.trim(), answer });
    send({ type: 'complete', messages: expandTurn(turn) }); res.end();
  } catch (error) {
    if (res.destroyed) return;
    const message = controller.signal.aborted ? 'The reply took too long. Please try again.'
      : error.status ? error.message : 'The reply could not be saved. Please try again.';
    if (res.headersSent) { send({ type: 'error', error: message }); res.end(); }
    else res.status(error.status || 503).json({ error: message });
    if (!error.status) console.error(JSON.stringify({ component: 'ai-chat', error: error.name }));
  } finally {
    clearTimeout(timeout); res.off('close', disconnect); busyUsers.delete(req.user.id);
  }
});

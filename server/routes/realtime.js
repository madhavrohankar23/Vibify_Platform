import { Router } from 'express';
import { z } from 'zod';
import { events } from '../services/events.js';
import { resources, Session, Profile, Post, serialize } from '../models/index.js';
import { requireConversation, scope, visibleAuthors, blockedIds } from '../services/access.js';
export const realtimeRouter = Router();
export async function allowed(change, userId) {
  const row = change.eventType === 'DELETE' ? change.old : change.new;
  const blocked = await blockedIds(userId);
  if ([row.user_id, row.sender_id, row.follower_id, row.following_id, row.from_user_id, row.to_user_id].some(id => blocked.includes(id))) return false;
  if (change.table === 'notifications') return row.user_id === userId;
  if (change.table === 'shares') return row.user_id === userId || !!await Post.exists({ $and: [{ id: row.post_id }, await scope('posts', userId)] });
  if (change.table === 'typing') { try { await requireConversation(row.conversation_id, userId); return true; } catch { return false; } }
  if (change.eventType !== 'DELETE') return resources[change.table] ? !!await resources[change.table].exists({ $and: [{ id: row.id }, await scope(change.table, userId, row.post_id ? { post_id: row.post_id } : {})] }) : false;
  if (change.table === 'messages') { try { await requireConversation(row.conversation_id, userId); return true; } catch { return false; } }
  if (change.table === 'vibe_requests') return [row.from_user_id, row.to_user_id].includes(userId);
  if (change.table === 'saved_posts') return row.user_id === userId;
  if (['posts', 'stories'].includes(change.table)) return (await visibleAuthors(userId)).includes(row.user_id);
  if (['likes', 'comments'].includes(change.table)) return !!await Post.exists({ $and: [{ id: row.post_id }, await scope('posts', userId)] });
  return change.table === 'follows';
}
realtimeRouter.get('/events', async (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
  res.write('data: {"table":"resync"}\n\n');
  let closed = false, pending = 0;
  let queue = Promise.resolve();
  const listener = change => {
    if (pending > 100) return res.end();
    pending++;
    queue = queue.then(async () => {
      if (closed) return;
      if (!await Session.exists({ id: req.session.id, expires_at: { $gt: new Date() } })) return res.end();
      if (!await allowed(change, req.user.id)) return;
      const safe = structuredClone(change);
      if (safe.table === 'profiles') { delete safe.new.last_notifications_read_at; delete safe.old.last_notifications_read_at; }
      if (!res.write(`data: ${JSON.stringify(safe)}\n\n`)) res.end();
    }).catch(() => res.end()).finally(() => pending--);
  };
  events.on('change', listener);
  const heartbeat = setInterval(async () => {
    try {
      if (!await Session.exists({ id: req.session.id, expires_at: { $gt: new Date() } })) return res.end();
      res.write(': heartbeat\n\n');
    } catch { res.end(); }
  }, 15000);
  req.on('close', () => { closed = true; clearInterval(heartbeat); events.off('change', listener); });
});
realtimeRouter.post('/typing/:id', async (req, res) => {
  z.string().uuid().parse(req.params.id);
  await requireConversation(req.params.id, req.user.id);
  events.emit('change', { table: 'typing', eventType: 'typing', new: { conversation_id: req.params.id, user_id: req.user.id }, old: {} });
  res.json({ ok: true });
});
realtimeRouter.get('/presence', async (req, res) => {
  const profiles = await Profile.find({ user_id: { $nin: await blockedIds(req.user.id) }, last_seen_at: { $gt: new Date(Date.now() - 90000) } }).select('user_id').lean();
  res.json({ data: profiles.map(serialize) });
});

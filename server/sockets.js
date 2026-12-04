import { Server } from 'socket.io';
import { z } from 'zod';
import { config } from './config.js';
import { Session, User, Profile, resources, serialize } from './models/index.js';
import { LiveEvent } from './models/social.js';
import { hash, fail } from './middleware/security.js';
import { events } from './services/events.js';
import { requireConversation, blockedIds } from './services/access.js';
import { allowed } from './routes/realtime.js';
import { sendMessage, acknowledgeMessages } from './services/messaging.js';

const online = new Map();
export const onlineIds = () => [...online.keys()];
const conversationSchema = z.object({ conversation_id: z.uuid() }).strict();
export function attachSockets(server) {
  const io = new Server(server, { cors: { origin: config.origin, credentials: true }, maxHttpBufferSize: 64000, pingInterval: 20000, pingTimeout: 15000,
    allowRequest: (req, done) => done(null, req.headers.origin ? req.headers.origin === config.origin : req.headers.host === new URL(config.origin).host && req.headers['sec-fetch-site'] === 'same-origin') });
  io.use(async (socket, next) => {
    try {
      const part = socket.request.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('vibify_session='));
      const token = part ? decodeURIComponent(part.slice('vibify_session='.length)) : '';
      if (!token) throw new Error();
      const session = await Session.findOne({ token_hash: hash(token), expires_at: { $gt: new Date() } }).lean();
      if (!session || !await User.exists({ id: session.user_id, needs_claim: false })) throw new Error();
      socket.data.userId = session.user_id; socket.data.sessionId = session.id; next();
    } catch { next(new Error('Please sign in to connect.')); }
  });
  const presence = async () => {
    for (const socket of io.sockets.sockets.values()) {
      const blocked = new Set(await blockedIds(socket.data.userId));
      socket.emit('presence:update', { users: onlineIds().filter(id => !blocked.has(id)) });
    }
  };
  io.on('connection', socket => {
    const userId = socket.data.userId;
    socket.join(`user:${userId}`);
    if (!online.has(userId)) online.set(userId, new Set()); online.get(userId).add(socket.id);
    void presence().catch(() => {});
    let windowStart = Date.now(), packets = 0;
    const validSession = async () => !!await Session.exists({ id: socket.data.sessionId, user_id: userId, expires_at: { $gt: new Date() } });
    const on = (name, handler) => socket.on(name, async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};
      try {
        if (Date.now() - windowStart > 60000) { windowStart = Date.now(); packets = 0; }
        if (++packets > 120) throw fail(429, 'Please slow down.');
        if (!await validSession()) { respond({ ok: false, error: 'Session expired.' }); socket.disconnect(true); return; }
        respond({ ok: true, data: await handler(payload) });
      } catch (error) { respond({ ok: false, error: error.status ? error.message : error.name === 'ZodError' ? 'Invalid event payload.' : 'The action could not be completed.' }); }
    });
    on('conversation:join', async input => { const { conversation_id } = conversationSchema.parse(input); await requireConversation(conversation_id, userId); socket.join(`conversation:${conversation_id}`); return { joined: true }; });
    on('conversation:leave', async input => { const { conversation_id } = conversationSchema.parse(input); socket.leave(`conversation:${conversation_id}`); return { left: true }; });
    on('message:send', input => sendMessage(userId, input));
    for (const name of ['message:delivered', 'message:read']) on(name, async input => { const { conversation_id, ids } = z.object({ conversation_id: z.uuid(), ids: z.array(z.uuid()).min(1).max(100) }).strict().parse(input); return acknowledgeMessages(userId, conversation_id, ids, name === 'message:read'); });
    for (const name of ['typing:start', 'typing:stop']) on(name, async input => {
      const { conversation_id } = conversationSchema.parse(input); await requireConversation(conversation_id, userId);
      for (const peer of await io.in(`conversation:${conversation_id}`).fetchSockets()) {
        if (peer.data.userId === userId) continue;
        try { await requireConversation(conversation_id, peer.data.userId); peer.emit('change', { table: 'typing', eventType: name, new: { conversation_id, user_id: userId, typing: name === 'typing:start' }, old: {} }); } catch { peer.leave(`conversation:${conversation_id}`); }
      }
      return { ok: true };
    });
    on('sync', async input => {
      const { cursor } = z.object({ cursor: z.string().regex(/^[a-f0-9]{24}$/).nullable().optional() }).strict().parse(input || {});
      const rows = await LiveEvent.find(cursor ? { _id: { $gt: cursor } } : {}).sort({ _id: cursor ? 1 : -1 }).limit(200).lean();
      if (!cursor) rows.reverse();
      const changes = [];
      for (const row of rows) {
        let data = resources[row.table] && row.action !== 'DELETE' ? await resources[row.table].findOne({ id: row.resource_id }).lean() : null;
        if (!data) data = { id: row.resource_id, user_id: row.owner_id, sender_id: row.actor_id, follower_id: row.actor_id, following_id: row.owner_id, from_user_id: row.actor_id, to_user_id: row.recipient_id, post_id: row.post_id, conversation_id: row.conversation_id };
        const change = { table: row.table, eventType: row.action, new: row.action === 'DELETE' ? {} : serialize(data), old: row.action === 'DELETE' ? serialize(data) : {}, event_id: String(row._id) };
        if (await allowed(change, userId)) { if (change.table === 'profiles') { delete change.new.last_notifications_read_at; delete change.old.last_notifications_read_at; } changes.push(change); }
      }
      return { events: changes, cursor: rows.at(-1)?._id.toString() || cursor || null, more: !!cursor && rows.length === 200, resync: true };
    });
    const heartbeat = setInterval(async () => {
      try { if (!await validSession()) return socket.disconnect(true); await Profile.updateOne({ user_id: userId }, { last_seen_at: new Date() }, { timestamps: false }); }
      catch { socket.disconnect(true); }
    }, 20000); heartbeat.unref();
    socket.on('disconnect', () => { clearInterval(heartbeat); online.get(userId)?.delete(socket.id); if (!online.get(userId)?.size) online.delete(userId); void presence().catch(() => {}); });
  });
  let queue = Promise.resolve(), pending = 0;
  const listener = change => {
    if (pending >= 100) { for (const socket of io.sockets.sockets.values()) socket.disconnect(false); return; }
    pending++;
    queue = queue.then(async () => {
      for (const socket of io.sockets.sockets.values()) {
        if (!await Session.exists({ id: socket.data.sessionId, expires_at: { $gt: new Date() } })) { socket.disconnect(true); continue; }
        if (!await allowed(change, socket.data.userId)) continue;
        const safe = structuredClone(change);
        if (safe.table === 'profiles') { delete safe.new.last_notifications_read_at; delete safe.old.last_notifications_read_at; }
        socket.emit('change', safe);
        if (change.table === 'profiles' && change.old.is_private !== undefined && change.new.is_private !== change.old.is_private) socket.emit('change', { table: 'resync', new: {}, old: {} });
        const eventName = { likes: 'post:liked', comments: 'post:commented', notifications: 'notification:new', follows: 'follower:update', stories: change.eventType === 'DELETE' ? 'story:expired' : 'story:created', messages: change.eventType === 'INSERT' ? 'message:received' : change.new.read_at ? 'message:read' : 'message:delivered' }[change.table];
        if (eventName) socket.emit(eventName, safe);
      }
    }).catch(() => { for (const socket of io.sockets.sockets.values()) socket.emit('change', { table: 'resync', new: {}, old: {} }); }).finally(() => pending--);
  };
  const resync = ({ users }) => { for (const user of users) io.to(`user:${user}`).emit('change', { table: 'resync', new: {}, old: {} }); void presence().catch(() => {}); };
  events.on('change', listener); events.on('resync', resync);
  return { io, close: async () => { events.off('change', listener); events.off('resync', resync); await io.close(); online.clear(); } };
}

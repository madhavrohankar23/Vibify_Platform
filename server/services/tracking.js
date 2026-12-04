import { createHash } from 'node:crypto';
import { AnalyticsEvent, Notification, LiveEvent, Embedding } from '../models/social.js';
import { Post, Profile, Conversation } from '../models/index.js';
import { publish } from './events.js';
import { profileText, socialConfig } from './social-config.js';

export async function track({ type, actor, owner, resource, key, session, at = new Date() }) {
  if (!owner || actor === owner) return;
  const record = { dedupe_key: key, event_type: type, actor_id: actor, owner_id: owner, resource_id: resource, occurred_at: at,
    ...(session ? { session_id: createHash('sha256').update(session).digest('hex') } : {}) };
  await AnalyticsEvent.updateOne({ dedupe_key: key }, { $setOnInsert: record }, { upsert: true });
}
export async function queueEmbedding(type, row) {
  const owner = type === 'profile' ? row : await Profile.findOne({ user_id: row.user_id }).lean();
  const resourceId = type === 'profile' ? row.user_id : row.id;
  if (!owner || owner.is_private) { await Embedding.deleteMany({ resource_type: type, resource_id: resourceId }); return; }
  const text = type === 'profile' ? profileText(row) : row.caption || '';
  const sourceHash = createHash('sha256').update(text).digest('hex');
  const filter = { resource_type: type, resource_id: resourceId, model: socialConfig.embeddingModel, version: socialConfig.embeddingVersion };
  const old = await Embedding.findOne(filter).select('source_hash').lean();
  if (old?.source_hash === sourceHash) return;
  await Embedding.updateOne(filter, { $set: { owner_id: row.user_id, source_hash: sourceHash, status: 'pending', attempts: 0, retry_at: new Date(), vector: [] } }, { upsert: true });
}
export async function notify({ owner, actor, kind, table, resource, key }) {
  if (!owner || actor === owner) return;
  const result = await Notification.findOneAndUpdate({ dedupe_key: key }, { $setOnInsert: { user_id: owner, actor_id: actor, kind, resource_type: table, resource_id: resource } }, { upsert: true, returnDocument: 'after' });
  publish('notifications', 'INSERT', result.toObject());
}
export async function recordChange(table, action, row, old = {}) {
  const data = action === 'DELETE' ? old : row;
  const actor = data.user_id || data.sender_id || data.follower_id || data.from_user_id;
  let owner = data.user_id;
  if (data.post_id) owner = (await Post.findOne({ id: data.post_id }).select('user_id').lean())?.user_id;
  if (table === 'follows') owner = data.following_id;
  if (table === 'vibe_requests') owner = action === 'UPDATE' ? data.from_user_id : data.to_user_id;
  if (table === 'messages') { const conv = await Conversation.findOne({ id: data.conversation_id }).lean(); owner = conv?.user1_id === actor ? conv?.user2_id : conv?.user1_id; }
  const kind = { likes: 'like', comments: 'comment', saved_posts: 'save', shares: 'share', follows: 'follow' }[table];
  if (kind && action === 'INSERT') {
    await track({ type: kind, actor, owner, resource: data.post_id || owner, key: `${table}:${data.id}`, at: new Date(data.created_at) });
    if (table !== 'saved_posts') await notify({ owner, actor, kind, table: data.post_id ? 'posts' : 'profiles', resource: data.post_id || actor, key: `${table}:${data.id}` });
  }
  if (kind && action === 'DELETE') {
    if (table !== 'follows') await AnalyticsEvent.updateMany({ dedupe_key: `${table}:${data.id}` }, { $set: { active: false } });
    if (table === 'follows') await track({ type: 'unfollow', actor, owner, resource: owner, key: `unfollow:${data.id}` });
  }
  if (['messages', 'vibe_requests'].includes(table) && action === 'INSERT') await notify({ owner, actor, kind: table === 'messages' ? 'message' : 'vibe_request', table: table === 'messages' ? 'conversations' : table, resource: data.conversation_id || data.id, key: `${table}:${data.id}` });
  if (table === 'vibe_requests' && action === 'UPDATE' && data.status === 'accepted' && old.status !== 'accepted') await notify({ owner: data.from_user_id, actor: data.to_user_id, kind: 'vibe_accepted', table: 'profiles', resource: data.to_user_id, key: `vibe-accepted:${data.id}` });
  if (['profiles', 'posts'].includes(table)) {
    if (action === 'DELETE') await Embedding.deleteMany({ resource_type: 'post', resource_id: data.id });
    else if (action === 'INSERT' || table === 'posts' || ['bio', 'interests', 'skills', 'username', 'display_name', 'is_private'].some(key => JSON.stringify(row[key]) !== JSON.stringify(old[key]))) await queueEmbedding(table === 'posts' ? 'post' : 'profile', row);
  }
  const stamp = action === 'DELETE' ? `delete:${data.id}` : `${data.id}:${new Date(data.updated_at || data.created_at).toISOString()}`;
  const event = await LiveEvent.findOneAndUpdate({ event_key: `${table}:${action}:${stamp}` }, { $setOnInsert: { table, action, resource_id: data.id, owner_id: owner, actor_id: actor, recipient_id: data.to_user_id || owner, conversation_id: data.conversation_id, post_id: data.post_id } }, { upsert: true, returnDocument: 'after' }).lean();
  publish(table, action, row, old, String(event._id));
}

import { Profile, VibeRequest, Conversation, Post, Follow } from '../models/index.js';
import { Block } from '../models/social.js';
import { fail } from '../middleware/security.js';
export const participant = id => ({ $or: [{ user1_id: id }, { user2_id: id }] });
export async function blockedIds(userId) {
  return (await Block.find({ $or: [{ user_id: userId }, { blocked_id: userId }] }).select('user_id blocked_id').lean()).map(row => row.user_id === userId ? row.blocked_id : row.user_id);
}
export async function assertNotBlocked(userId, otherId) {
  if (await Block.exists({ $or: [{ user_id: userId, blocked_id: otherId }, { user_id: otherId, blocked_id: userId }] })) throw fail(403, 'This connection is unavailable');
}
export async function connections(userId) {
  const requests = await VibeRequest.find({ status: 'accepted', $or: [{ from_user_id: userId }, { to_user_id: userId }] }).select('from_user_id to_user_id').lean();
  return [userId, ...requests.map(row => row.from_user_id === userId ? row.to_user_id : row.from_user_id)];
}
export async function profileScope(userId) {
  return { $and: [{ user_id: { $nin: await blockedIds(userId) } }, { $or: [{ is_private: false }, { user_id: { $in: await connections(userId) } }] }] };
}
export async function visibleAuthors(userId) {
  const [profiles, requests] = await Promise.all([Profile.find({ is_private: false }).select('user_id').lean(), VibeRequest.find({ status: 'accepted', $or: [{ from_user_id: userId }, { to_user_id: userId }] }).lean()]);
  const blocked = new Set(await blockedIds(userId));
  return [...new Set([userId, ...profiles.map(p => p.user_id), ...requests.map(r => r.from_user_id === userId ? r.to_user_id : r.from_user_id)])].filter(id => !blocked.has(id));
}
export async function scope(table, userId, filter = {}) {
  const blocked = await blockedIds(userId);
  if (table === 'profiles') return { user_id: { $nin: blocked } };
  if (table === 'follows') return { follower_id: { $nin: blocked }, following_id: { $nin: blocked } };
  if (table === 'vibe_requests') return { $and: [{ $or: [{ from_user_id: userId }, { to_user_id: userId }] }, { from_user_id: { $nin: blocked }, to_user_id: { $nin: blocked } }] };
  if (table === 'conversations') return { ...participant(userId), user1_id: { $nin: blocked }, user2_id: { $nin: blocked } };
  if (table === 'messages') return { conversation_id: { $in: (await Conversation.find({ ...participant(userId), user1_id: { $nin: blocked }, user2_id: { $nin: blocked } }).select('id').lean()).map(c => c.id) } };
  if (table === 'saved_posts') return { user_id: userId };
  const connected = await connections(userId);
  const visible = { $and: [{ user_id: { $nin: blocked } }, { $or: [{ owner_private: false }, { user_id: { $in: connected } }] }] };
  if (table === 'posts') return visible;
  if (table === 'stories') {
    const following = (await Follow.find({ follower_id: userId }).select('following_id').lean()).map(row => row.following_id);
    return { $and: [visible, { expires_at: { $gt: new Date() } }, { $or: [{ visibility: 'public' }, { visibility: { $exists: false } }, { user_id: { $in: [userId, ...following] } }] }] };
  }
  if (table === 'likes' || table === 'comments') {
    const postFilters = [filter, ...(filter.$and || [])].filter(part => part.post_id).map(part => ({ id: part.post_id }));
    return { user_id: { $nin: blocked }, post_id: { $in: (await Post.find({ $and: [visible, ...postFilters] }).select('id').lean()).map(p => p.id) } };
  }
  throw fail(404, 'Unknown resource');
}
export async function requireConversation(id, userId) {
  const conv = await Conversation.findOne({ id, ...participant(userId) });
  if (!conv) throw fail(403, 'Conversation is not accessible');
  await assertNotBlocked(userId, conv.user1_id === userId ? conv.user2_id : conv.user1_id);
  return conv;
}

import { createHash } from 'node:crypto';
import { DiscoveryCache } from '../models/social.js';
import { Post, Profile, Like, SavedPost } from '../models/index.js';
import { scope, profileScope } from './access.js';
import { socialConfig } from './social-config.js';
import { fail } from '../middleware/security.js';
export async function cachedPage(userId, kind, parameters, cursor, build) {
  let cache, offset = 0;
  const preferences = kind === 'match' || kind === 'trends' ? await Profile.findOne({ user_id: userId }).select('interests skills personalization bio is_private -_id').lean() : null;
  const key = createHash('sha256').update(JSON.stringify([userId, kind, parameters, preferences])).digest('hex');
  if (cursor) {
    let decoded; try { decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString()); } catch { throw fail(400, 'Invalid page cursor'); }
    if (typeof decoded.id !== 'string' || !Number.isInteger(decoded.offset) || decoded.offset < 0 || decoded.offset > 500) throw fail(400, 'Invalid page cursor');
    cache = await DiscoveryCache.findOne({ id: decoded.id, user_id: userId, kind, key, expires_at: { $gt: new Date() } }).lean(); offset = decoded.offset;
    if (!cache) throw fail(409, 'These results have refreshed. Start from the first page.');
  } else {
    cache = await DiscoveryCache.findOne({ key, expires_at: { $gt: new Date() } }).lean();
    if (!cache) {
      const result = await build();
      cache = await DiscoveryCache.findOneAndUpdate({ key }, { $set: { user_id: userId, kind, entries: result.entries.slice(0, socialConfig.candidates), meta: result.meta || {}, expires_at: new Date(Date.now() + socialConfig.cacheSeconds * 1000) } }, { upsert: true, returnDocument: 'after' }).lean();
    }
  }
  const entries = cache.entries.slice(offset, offset + 20);
  return { entries, meta: cache.meta, next_cursor: offset + 20 < cache.entries.length ? Buffer.from(JSON.stringify({ id: cache.id, offset: offset + 20 })).toString('base64url') : null };
}
export async function hydrate(entries, userId) {
  const postIds = entries.filter(e => e.type === 'post').map(e => e.id), profileIds = entries.filter(e => e.type === 'profile').map(e => e.id);
  const posts = await Post.find({ $and: [{ id: { $in: postIds } }, await scope('posts', userId)] }).lean();
  const profiles = await Profile.find({ $and: [{ user_id: { $in: [...profileIds, ...posts.map(p => p.user_id)] } }, await profileScope(userId)] }).select('user_id username display_name avatar_url bio interests skills').lean();
  const people = new Map(profiles.map(p => [p.user_id, p]));
  const [likes, saves] = await Promise.all([Like.find({ user_id: userId, post_id: { $in: postIds } }).select('post_id').lean(), SavedPost.find({ user_id: userId, post_id: { $in: postIds } }).select('post_id').lean()]);
  const postMap = new Map(posts.map(p => [p.id, p]));
  return entries.flatMap(entry => {
    const record = entry.type === 'post' ? postMap.get(entry.id) : people.get(entry.id);
    if (!record || (entry.type === 'post' && !people.has(record.user_id))) return [];
    const { _id: _internal, ...safe } = record;
    return [{ ...entry, record: safe, ...(entry.type === 'post' ? { author: people.get(record.user_id), isLiked: likes.some(l => l.post_id === entry.id), isSaved: saves.some(s => s.post_id === entry.id) } : {}) }];
  });
}

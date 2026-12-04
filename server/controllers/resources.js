import { z } from 'zod';
import { resources, User, Profile, Post, Like, Comment, SavedPost, Follow, Conversation, VibeRequest, serialize } from '../models/index.js';
import { scope, requireConversation, assertNotBlocked } from '../services/access.js';
import { parseQuery } from '../services/query.js';
import { fail } from '../middleware/security.js';
import { recordChange as publish, queueEmbedding } from '../services/tracking.js';
import { categories, postFields, profileText, searchTokens } from '../services/social-config.js';
import { prepareStory, cleanupStories } from '../services/stories.js';
import { StoryCleanup, Embedding, DiscoveryCache, Share } from '../models/social.js';
import { events } from '../services/events.js';
import { Story } from '../models/index.js';
import { sendMessage } from '../services/messaging.js';
import { validateMediaReference } from '../services/media.js';
const id = z.string().uuid();
const text = max => z.string().max(max);
const media = text(2000).nullable().optional();
const createSchemas = {
  posts: z.object({ user_id: id, image_url: text(2000).min(1), caption: text(5000).optional(), location: text(200).optional(), category: z.enum(categories).optional() }),
  likes: z.object({ user_id: id, post_id: id }), saved_posts: z.object({ user_id: id, post_id: id }),
  comments: z.object({ user_id: id, post_id: id, parent_id: id.optional(), text: text(5000).trim().min(1) }),
  follows: z.object({ follower_id: id, following_id: id }),
  conversations: z.object({ user1_id: id, user2_id: id }),
  messages: z.object({ conversation_id: id, sender_id: id, content: text(10000).trim().min(1), type: z.enum(['text', 'voice', 'image']).optional(), audio_url: media, image_url: media, request_id: id.optional(), shared_post_id: id.optional() }),
  stories: z.object({ user_id: id, image_url: text(2000).min(1).optional(), caption: text(2000).nullable().optional(), media_type: z.enum(['image', 'video', 'text']).optional(), visibility: z.enum(['public', 'followers']).optional() }),
  vibe_requests: z.object({ from_user_id: id, to_user_id: id }),
};
const date = z.string().datetime({ offset: true });
const updateSchemas = {
  profiles: z.object({ username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._]+$/).transform(s => s.toLowerCase()).optional(), display_name: text(100).optional(), bio: text(2000).optional(), website: text(300).optional(), is_private: z.boolean().optional(), avatar_url: media, last_seen_at: date.optional(), last_notifications_read_at: date.optional() }),
  posts: z.object({ caption: text(5000).optional(), location: text(200).optional(), category: z.enum(categories).optional() }),
  comments: z.object({ text: text(5000).trim().min(1) }),
  conversations: z.object({ updated_at: date }),
  messages: z.object({ read_at: date }),
  vibe_requests: z.object({ status: z.enum(['accepted', 'rejected']), updated_at: date.optional() }),
};
const ownerField = table => ({ follows: 'follower_id', vibe_requests: 'from_user_id', messages: 'sender_id' }[table] || 'user_id');
updateSchemas.profiles = updateSchemas.profiles.extend({ interests: z.array(z.string().trim().min(1).max(40)).max(20).optional(), skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(), personalization: z.boolean().optional() });
export async function resourceController(req, res) {
  const table = req.params.resource, Model = resources[table];
  if (!Model) throw fail(404, 'Unknown resource');
  const { spec, filter, projection, sort } = parseQuery(JSON.parse(req.query.q || '{}'), Model);
  const access = await scope(table, req.user.id, filter);
  const scoped = { $and: [filter, access] };
  if (req.method === 'GET') {
    if (table === 'profiles' && spec.fields !== '*') projection.user_id = 1;
    const count = spec.count ? await Model.countDocuments(scoped) : null;
    const rows = spec.head ? [] : await Model.find(scoped, projection).sort(sort).skip(spec.offset).limit(spec.limit).lean();
    if (table === 'profiles') rows.forEach(row => { if (row.user_id !== req.user.id) delete row.last_notifications_read_at; });
    return res.json({ data: rows, count, error: null });
  }
  if (req.method === 'POST') {
    const schema = createSchemas[table]; if (!schema) throw fail(405, 'Creation unavailable');
    const data = schema.strict().parse(req.body);
    if (table === 'conversations') {
      if (![data.user1_id, data.user2_id].includes(req.user.id)) throw fail(403, 'Not a participant');
      if (data.user1_id === data.user2_id) throw fail(400, 'Cannot message yourself');
      const other = data.user1_id === req.user.id ? data.user2_id : data.user1_id;
      await assertNotBlocked(req.user.id, other);
      if (!await User.exists({ id: other })) throw fail(404, 'User not found');
      const mutual = await Follow.countDocuments({ $or: [{ follower_id: req.user.id, following_id: other }, { follower_id: other, following_id: req.user.id }] });
      const accepted = await VibeRequest.exists({ status: 'accepted', $or: [{ from_user_id: req.user.id, to_user_id: other }, { from_user_id: other, to_user_id: req.user.id }] });
      if (mutual !== 2 && !accepted) throw fail(403, 'Connect with this person before messaging');
      [data.user1_id, data.user2_id] = [data.user1_id, data.user2_id].sort();
      const row = await Conversation.findOneAndUpdate(data, { $setOnInsert: data }, { upsert: true, returnDocument: 'after', runValidators: true });
      await publish(table, 'INSERT', serialize(row)); return res.status(201).json({ data: [serialize(row)], error: null });
    }
    if (data[ownerField(table)] !== req.user.id) throw fail(403, 'You can only create your own records');
    if (data.post_id) {
      if (!await Post.exists({ $and: [{ id: data.post_id }, await scope('posts', req.user.id)] })) throw fail(403, 'Post is not accessible');
      if (data.parent_id && !await Comment.exists({ id: data.parent_id, post_id: data.post_id })) throw fail(400, 'Reply must belong to this post');
    }
    if (table === 'follows' || table === 'vibe_requests') {
      const target = data.following_id || data.to_user_id;
      await assertNotBlocked(req.user.id, target);
      if (target === req.user.id) throw fail(400, 'Cannot connect to yourself');
      if (!await User.exists({ id: target })) throw fail(404, 'User not found');
      if (table === 'follows') {
        const profile = await Profile.findOne({ user_id: target });
        if (profile?.is_private && !await VibeRequest.exists({ status: 'accepted', $or: [{ from_user_id: req.user.id, to_user_id: target }, { from_user_id: target, to_user_id: req.user.id }] })) throw fail(403, 'A private profile must accept your vibe request first');
      }
    }
    if (table === 'messages') {
      const { sender_id: _sender, ...message } = data;
      return res.status(201).json({ data: [await sendMessage(req.user.id, message)], error: null });
    }
    for (const key of ['image_url', 'audio_url']) if (data[key]) await validateMediaReference(data[key], req.user.id, table === 'messages');
    if (table === 'posts') Object.assign(data, postFields(data), { owner_private: !!(await Profile.findOne({ user_id: req.user.id }).select('is_private').lean())?.is_private });
    if (table === 'stories') await prepareStory(data, req.user.id);
    const row = await Model.create(data);
    await publish(table, 'INSERT', serialize(row));
    return res.status(201).json({ data: [serialize(row)], error: null });
  }
  if (!spec.filters.length && !spec.or) throw fail(400, 'A mutation requires a filter');
  if (table === 'profiles' && req.method === 'DELETE' || table === 'conversations' && req.method === 'DELETE') throw fail(405, 'Deletion unavailable');
  const rows = await Model.find(scoped).limit(501);
  if (rows.length > 500) throw fail(400, 'Mutation exceeds 500 records');
  if (!rows.length) {
    if (table === 'messages' && req.method === 'PATCH' && spec.filters.some(([key, op, value]) => key === 'read_at' && op === 'is' && value === null)) return res.json({ data: [], error: null });
    throw fail(404, 'Record not found or not accessible');
  }
  const data = req.method === 'PATCH' ? updateSchemas[table]?.strict().parse(req.body) : null;
  if (req.method === 'PATCH' && !data) throw fail(405, 'Update unavailable');
  for (const row of rows) {
    const expectedOwner = table === 'vibe_requests' && data ? 'to_user_id' : ownerField(table);
    if (table === 'conversations') await requireConversation(row.id, req.user.id);
    else if (table === 'messages' && data) { if (row.sender_id === req.user.id) throw fail(403, 'Only the recipient can mark a message read'); }
    else if (row[expectedOwner] !== req.user.id) throw fail(403, 'You do not own this record');
  }
  if (data?.avatar_url) await validateMediaReference(data.avatar_url, req.user.id);
  if (data?.last_seen_at) data.last_seen_at = new Date().toISOString();
  if (data?.last_notifications_read_at) data.last_notifications_read_at = new Date().toISOString();
  if (data?.read_at) data.read_at = new Date().toISOString();
  const changed = [];
  for (const row of rows) {
    const old = serialize(row);
    if (data) {
      // Restrict denormalized visibility before making a profile private; open it only afterwards.
      if (table === 'profiles' && data.is_private === true) {
        await Promise.all([Post.updateMany({ user_id: row.user_id }, { owner_private: true }), Story.updateMany({ user_id: row.user_id }, { owner_private: true }), Embedding.deleteMany({ owner_id: row.user_id })]);
      }
      row.set(data);
      if (table === 'messages' && data.read_at && !row.delivered_at) row.delivered_at = data.read_at;
      if (table === 'posts') row.set(postFields(row));
      if (table === 'profiles') row.set({ search_tokens: searchTokens(profileText(row)) });
      await row.save();
      if (table === 'profiles' && data.is_private === false) await Promise.all([Post.updateMany({ user_id: row.user_id }, { owner_private: false }), Story.updateMany({ user_id: row.user_id }, { owner_private: false })]);
      if (table === 'profiles' && data.is_private === false && old.is_private) for await (const post of Post.find({ user_id: row.user_id }).lean().cursor({ batchSize: 100 })) await queueEmbedding('post', post);
      changed.push(serialize(row)); await publish(table, 'UPDATE', serialize(row), old);
      if (table === 'profiles' && ['interests', 'skills', 'personalization', 'is_private'].some(key => key in data)) {
        await DiscoveryCache.deleteMany({ user_id: req.user.id }); events.emit('resync', { users: [req.user.id] });
      }
    }
    else {
      await row.deleteOne();
      if (table === 'posts') await Promise.all([Like.deleteMany({ post_id: row.id }), Comment.deleteMany({ post_id: row.id }), SavedPost.deleteMany({ post_id: row.id }), Share.deleteMany({ post_id: row.id })]);
      if (table === 'comments') await Comment.updateMany({ parent_id: row.id }, { $unset: { parent_id: 1 } });
      if (table === 'stories') { await StoryCleanup.updateOne({ story_id: row.id }, { $set: { due_at: new Date() } }); await cleanupStories(); }
      changed.push(old); await publish(table, 'DELETE', {}, old);
    }
  }
  return res.json({ data: changed, error: null });
}

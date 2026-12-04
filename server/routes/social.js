import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { Post, Profile, Story, serialize } from '../models/index.js';
import { events } from '../services/events.js';
import { Block, Share, StoryView, StoryReaction, StoryReply, Notification, DiscoveryCache, RecommendationFeedback, SearchHistory, Embedding } from '../models/social.js';
import { scope, blockedIds, assertNotBlocked } from '../services/access.js';
import { requireStory } from '../services/stories.js';
import { track, notify, recordChange } from '../services/tracking.js';
import { creatorAnalytics } from '../services/analytics.js';
import { cachedPage, hydrate } from '../services/discovery-cache.js';
import { getTrending } from '../services/trending.js';
import { categories } from '../services/social-config.js';
import { fail } from '../middleware/security.js';
import { search, recommendations } from '../services/discovery.js';

export const socialRouter = Router();
const id = z.uuid(), writeLimit = rateLimit({ windowMs: 60000, limit: 120, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Please slow down and try again shortly.' } });
const discoveryLimit = rateLimit({ windowMs: 60000, limit: 40, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Please wait a moment before searching again.' } });
socialRouter.use((req, res, next) => req.method === 'GET' ? next() : writeLimit(req, res, next));
socialRouter.get('/stories', async (req, res) => {
  const stories = await Story.find(await scope('stories', req.user.id)).sort({ created_at: 1, id: 1 }).limit(500).lean();
  const [profiles, views] = await Promise.all([Profile.find({ user_id: { $in: [...new Set(stories.map(s => s.user_id))] } }).select('user_id username avatar_url display_name').lean(), StoryView.find({ user_id: req.user.id, story_id: { $in: stories.map(s => s.id) } }).select('story_id').lean()]);
  const viewed = new Set(views.map(v => v.story_id));
  const groups = profiles.map(profile => ({ ...serialize(profile), stories: stories.filter(s => s.user_id === profile.user_id).map(s => ({ ...serialize(s), viewed: viewed.has(s.id) })), hasUnviewed: stories.some(s => s.user_id === profile.user_id && !viewed.has(s.id)) }));
  groups.sort((a, b) => Number(b.user_id === req.user.id) - Number(a.user_id === req.user.id) || Number(b.hasUnviewed) - Number(a.hasUnviewed));
  res.json({ groups });
});
socialRouter.get('/stories/:id', async (req, res) => {
  const story = await requireStory(id.parse(req.params.id), req.user.id);
  const author = await Profile.findOne({ user_id: story.user_id }).select('user_id username display_name avatar_url').lean();
  res.json({ story: serialize(story), author: serialize(author) });
});
socialRouter.post('/stories/:id/view', async (req, res) => {
  const { completed = false } = z.object({ completed: z.boolean().optional() }).strict().parse(req.body);
  const story = await requireStory(id.parse(req.params.id), req.user.id);
  if (story.user_id === req.user.id) return res.json({ ok: true });
  const view = await StoryView.findOneAndUpdate({ story_id: story.id, user_id: req.user.id }, { $setOnInsert: { owner_id: story.user_id, expires_at: story.expires_at } }, { upsert: true, returnDocument: 'after' });
  await track({ type: 'story_view', actor: req.user.id, owner: story.user_id, resource: story.id, key: `story-view:${story.id}:${req.user.id}`, session: req.session.id });
  if (completed && Date.now() - +view.created_at >= 4000) {
    await StoryView.updateOne({ id: view.id, completed_at: { $exists: false } }, { $set: { completed_at: new Date() } });
    await track({ type: 'story_complete', actor: req.user.id, owner: story.user_id, resource: story.id, key: `story-complete:${story.id}:${req.user.id}`, session: req.session.id });
  }
  res.json({ ok: true });
});
socialRouter.post('/stories/:id/reaction', async (req, res) => {
  const { reaction } = z.object({ reaction: z.enum(['💛', '🔥', '😂', '👏']) }).strict().parse(req.body);
  const story = await requireStory(id.parse(req.params.id), req.user.id);
  await StoryReaction.updateOne({ story_id: story.id, user_id: req.user.id }, { $set: { reaction }, $setOnInsert: { owner_id: story.user_id, expires_at: story.expires_at } }, { upsert: true });
  await notify({ owner: story.user_id, actor: req.user.id, kind: 'story_reaction', table: 'stories', resource: story.id, key: `story-reaction:${story.id}:${req.user.id}` });
  res.json({ ok: true });
});
socialRouter.post('/stories/:id/replies', async (req, res) => {
  const body = z.object({ text: z.string().trim().min(1).max(2000), request_id: id }).strict().parse(req.body);
  const story = await requireStory(id.parse(req.params.id), req.user.id);
  const old = await StoryReply.findOne({ user_id: req.user.id, request_id: body.request_id }).lean();
  if (old && (old.story_id !== story.id || old.text !== body.text)) throw fail(409, 'Request ID already used');
  const reply = old || await StoryReply.create({ ...body, story_id: story.id, user_id: req.user.id, owner_id: story.user_id, expires_at: story.expires_at });
  await notify({ owner: story.user_id, actor: req.user.id, kind: 'story_reply', table: 'stories', resource: story.id, key: `story-reply:${reply.id}` });
  res.status(201).json({ data: serialize(reply) });
});
socialRouter.get('/stories/:id/activity', async (req, res) => {
  const story = await requireStory(id.parse(req.params.id), req.user.id);
  if (story.user_id !== req.user.id) throw fail(403, 'Only the story owner can see activity.');
  const excluded = await blockedIds(req.user.id), filter = { story_id: story.id, user_id: { $nin: excluded } };
  const [views, reactions, replies, count] = await Promise.all([StoryView.find(filter).sort({ created_at: -1 }).limit(100).lean(), StoryReaction.find(filter).sort({ updated_at: -1 }).limit(100).lean(), StoryReply.find(filter).sort({ created_at: -1 }).limit(100).lean(), StoryView.countDocuments(filter)]);
  const people = await Profile.find({ user_id: { $in: [...new Set([...views, ...reactions, ...replies].map(v => v.user_id))] } }).select('user_id username avatar_url').lean();
  const attach = rows => rows.map(row => ({ ...serialize(row), username: people.find(p => p.user_id === row.user_id)?.username || 'Viber' }));
  res.json({ count, views: attach(views), reactions: attach(reactions), replies: attach(replies) });
});
socialRouter.post('/track', async (req, res) => {
  const { type, resource_id } = z.object({ type: z.enum(['impression', 'profile_view']), resource_id: id }).strict().parse(req.body);
  // Known automation agents do not contribute impressions. This is not a bot-proof identity system.
  if (/bot|crawler|spider|headless/i.test(req.get('user-agent') || '')) return res.json({ ok: true, counted: false });
  let owner;
  if (type === 'impression') {
    const post = await Post.findOne({ $and: [{ id: resource_id }, await scope('posts', req.user.id)] }).select('user_id').lean();
    if (!post) throw fail(404, 'Post is not accessible'); owner = post.user_id;
  } else {
    await assertNotBlocked(req.user.id, resource_id);
    const profile = await Profile.findOne({ user_id: resource_id }).select('user_id').lean();
    if (!profile) throw fail(404, 'Profile not found'); owner = profile.user_id;
  }
  await track({ type, actor: req.user.id, owner, resource: resource_id, key: `${type}:${resource_id}:${req.user.id}:${Math.floor(Date.now() / 1800000)}`, session: req.session.id });
  res.json({ ok: true });
});
socialRouter.get('/pulse', async (req, res) => {
  const { days = '30' } = z.object({ days: z.enum(['7', '30', '90']).optional() }).strict().parse(req.query);
  res.json(await creatorAnalytics(req.user.id, Number(days)));
});
socialRouter.get('/pulse/:id', async (req, res) => { if (id.parse(req.params.id) !== req.user.id) throw fail(403, 'Analytics are private.'); res.json(await creatorAnalytics(req.user.id, 30)); });
socialRouter.get('/trends', async (req, res) => {
  const { days = '7', category = 'all', personalized = 'false', cursor } = z.object({ days: z.enum(['1', '7', '30']).optional(), category: z.enum(['all', ...categories]).optional(), personalized: z.enum(['true', 'false']).optional(), cursor: z.string().max(300).optional() }).strict().parse(req.query);
  const page = await cachedPage(req.user.id, 'trends', { days, category, personalized }, cursor, () => getTrending(req.user.id, Number(days), category, personalized === 'true'));
  res.json({ ...page, entries: await hydrate(page.entries, req.user.id) });
});
socialRouter.post('/posts/:id/share', async (req, res) => {
  z.object({}).strict().parse(req.body);
  const post = await Post.findOne({ $and: [{ id: id.parse(req.params.id) }, await scope('posts', req.user.id)] }).lean();
  if (!post) throw fail(404, 'Post is not accessible');
  const share = await Share.findOneAndUpdate({ user_id: req.user.id, post_id: post.id }, { $setOnInsert: { user_id: req.user.id, post_id: post.id } }, { upsert: true, returnDocument: 'after' });
  await recordChange('shares', 'INSERT', serialize(share)); res.json({ ok: true });
});
socialRouter.get('/blocks', async (req, res) => {
  const rows = await Block.find({ user_id: req.user.id }).lean();
  const profiles = await Profile.find({ user_id: { $in: rows.map(r => r.blocked_id) } }).select('user_id username').lean();
  res.json({ data: rows.map(row => ({ ...serialize(row), username: profiles.find(p => p.user_id === row.blocked_id)?.username || 'Viber' })) });
});
socialRouter.post('/blocks/:id', async (req, res) => {
  const target = id.parse(req.params.id); if (target === req.user.id) throw fail(400, 'You cannot block yourself.');
  if (!await Profile.exists({ user_id: target })) throw fail(404, 'User not found');
  await Block.updateOne({ user_id: req.user.id, blocked_id: target }, { $setOnInsert: { user_id: req.user.id, blocked_id: target } }, { upsert: true });
  await DiscoveryCache.deleteMany({ user_id: { $in: [req.user.id, target] } });
  events.emit('resync', { users: [req.user.id, target] });
  res.json({ ok: true });
});
socialRouter.delete('/blocks/:id', async (req, res) => { const target = id.parse(req.params.id); await Block.deleteOne({ user_id: req.user.id, blocked_id: target }); await DiscoveryCache.deleteMany({ user_id: { $in: [req.user.id, target] } }); events.emit('resync', { users: [req.user.id, target] }); res.json({ ok: true }); });
socialRouter.post('/match/feedback', async (req, res) => {
  const body = z.object({ resource_id: id, resource_type: z.enum(['post', 'profile']) }).strict().parse(req.body);
  await RecommendationFeedback.updateOne({ user_id: req.user.id, ...body }, { $set: { expires_at: new Date(Date.now() + 90 * 86400000) } }, { upsert: true });
  await DiscoveryCache.deleteMany({ user_id: req.user.id, kind: 'match' }); res.json({ ok: true });
});
socialRouter.delete('/match/feedback', async (req, res) => { await RecommendationFeedback.deleteMany({ user_id: req.user.id }); await DiscoveryCache.deleteMany({ user_id: req.user.id, kind: 'match' }); res.json({ ok: true }); });
socialRouter.get('/search/history', async (req, res) => res.json({ data: (await SearchHistory.find({ user_id: req.user.id }).sort({ updated_at: -1 }).limit(12).lean()).map(serialize) }));
socialRouter.post('/search/history', async (req, res) => { const { query } = z.object({ query: z.string().trim().min(2).max(200) }).strict().parse(req.body); await SearchHistory.updateOne({ user_id: req.user.id, query }, { $set: { expires_at: new Date(Date.now() + 90 * 86400000) } }, { upsert: true }); res.json({ ok: true }); });
socialRouter.delete('/search/history', async (req, res) => { await Promise.all([SearchHistory.deleteMany({ user_id: req.user.id }), Embedding.deleteMany({ owner_id: req.user.id, resource_type: 'query' }), DiscoveryCache.deleteMany({ user_id: req.user.id, kind: 'search' })]); res.json({ ok: true }); });
socialRouter.get('/search', discoveryLimit, async (req, res) => {
  const { q, type = 'all', semantic = 'true', cursor } = z.object({ q: z.string().trim().min(2).max(200), type: z.enum(['all', 'people', 'posts', 'hashtags', 'skills', 'interests']).optional(), semantic: z.enum(['true', 'false']).optional(), cursor: z.string().max(300).optional() }).strict().parse(req.query);
  const page = await cachedPage(req.user.id, 'search', { q, type, semantic }, cursor, () => search(req.user.id, q, type, semantic === 'true'));
  res.json({ ...page, entries: await hydrate(page.entries, req.user.id) });
});
socialRouter.get('/match', discoveryLimit, async (req, res) => {
  const { type = 'all', cursor } = z.object({ type: z.enum(['all', 'people', 'posts']).optional(), cursor: z.string().max(300).optional() }).strict().parse(req.query);
  const page = await cachedPage(req.user.id, 'match', { type }, cursor, () => recommendations(req.user.id, type));
  const dismissed = new Set((await RecommendationFeedback.find({ user_id: req.user.id, expires_at: { $gt: new Date() } }).select('resource_id').lean()).map(f => f.resource_id));
  res.json({ ...page, entries: await hydrate(page.entries.filter(e => !dismissed.has(e.id)), req.user.id) });
});
socialRouter.get('/notifications', async (req, res) => {
  const filter = { user_id: req.user.id, actor_id: { $nin: await blockedIds(req.user.id) } };
  const rows = await Notification.find(filter).sort({ created_at: -1 }).limit(100).lean();
  const profiles = await Profile.find({ user_id: { $in: rows.map(r => r.actor_id) } }).select('user_id username avatar_url').lean();
  res.json({ data: rows.map(row => ({ ...serialize(row), actor: profiles.find(p => p.user_id === row.actor_id) })), unread: await Notification.countDocuments({ ...filter, read_at: null }) });
});
socialRouter.post('/notifications/read', async (req, res) => { z.object({}).strict().parse(req.body); await Notification.updateMany({ user_id: req.user.id, read_at: null }, { read_at: new Date() }); events.emit('resync', { users: [req.user.id] }); res.json({ ok: true }); });

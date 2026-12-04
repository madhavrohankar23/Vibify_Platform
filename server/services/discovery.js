import { Post, Profile, Follow, Like, SavedPost } from '../models/index.js';
import { Embedding, RecommendationFeedback, AnalyticsEvent } from '../models/social.js';
import { scope, profileScope, blockedIds } from './access.js';
import { tokens, profileText, socialConfig, cosine, overlap } from './social-config.js';
import { queryEmbedding } from './embeddings.js';
const stop = new Set('a an and are for from how i in interested is me of on or related someone that the to who with knows interested posts developers'.split(' '));
const queryTerms = q => tokens(q).filter(t => !stop.has(t));

async function candidates(Model, filter, terms, limit) {
  const matching = terms.length ? await Model.find({ $and: [filter, { search_tokens: { $in: terms } }] }).sort({ created_at: -1, id: 1 }).limit(limit).lean() : [];
  if (matching.length >= limit) return matching;
  const fresh = await Model.find({ $and: [filter, { id: { $nin: matching.map(r => r.id) } }] }).sort({ created_at: -1, id: 1 }).limit(limit - matching.length).lean();
  return [...matching, ...fresh];
}
async function vectors(rows) {
  const ids = rows.map(row => row.type === 'profile' ? row.data.user_id : row.data.id);
  return new Map((await Embedding.find({ resource_id: { $in: ids }, resource_type: { $in: ['post', 'profile'] }, model: socialConfig.embeddingModel, version: socialConfig.embeddingVersion, status: 'ready' }).select('resource_id vector').lean()).map(e => [e.resource_id, e.vector]));
}
export async function search(userId, query, type, semantic) {
  const terms = queryTerms(query), limit = Math.floor(socialConfig.candidates / 2);
  const postsFilter = await scope('posts', userId), peopleFilter = await profileScope(userId);
  const [posts, people] = await Promise.all([
    ['all', 'posts', 'hashtags'].includes(type) ? candidates(Post, type === 'hashtags' ? { $and: [postsFilter, { hashtags: { $in: terms.map(t => t.replace(/^#/, '')) } }] } : postsFilter, terms, limit) : [],
    ['all', 'people', 'skills', 'interests'].includes(type) ? candidates(Profile, peopleFilter, terms, limit) : [],
  ]);
  const rows = [...posts.map(data => ({ type: 'post', data })), ...people.map(data => ({ type: 'profile', data }))];
  const vector = semantic ? await queryEmbedding(query, userId) : null, embeddingMap = await vectors(rows);
  const ranked = rows.map(({ type: kind, data }) => {
    const resource = kind === 'profile' ? data.user_id : data.id;
    const text = kind === 'post' ? data.caption || '' : type === 'skills' ? (data.skills || []).join(' ') : type === 'interests' ? (data.interests || []).join(' ') : profileText(data);
    const words = tokens(text), keyword = terms.length ? terms.filter(term => words.some(word => word.startsWith(term.replace(/^#/, '')))).length / terms.length : 0;
    const similarity = vector ? cosine(vector, embeddingMap.get(resource)) : 0;
    const exact = kind === 'profile' && data.username.toLowerCase() === query.toLowerCase() ? 1 : 0;
    return { id: resource, type: kind, score: Math.max(exact, vector && embeddingMap.has(resource) ? .75 * similarity + .25 * keyword : keyword), keyword, similarity, reason: similarity > keyword ? 'Related meaning' : 'Matches your search' };
  }).filter(row => row.keyword > 0 || (vector && row.similarity >= .42)).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { entries: ranked, meta: { mode: vector ? 'hybrid' : 'keyword', candidate_limit: socialConfig.candidates, suggestions: [...new Set([...posts.flatMap(p => p.hashtags || []), ...people.flatMap(p => [...(p.skills || []), ...(p.interests || [])])])].filter(t => t.toLowerCase().includes(query.toLowerCase())).slice(0, 6) } };
}
export async function recommendations(userId, type = 'all') {
  const me = await Profile.findOne({ user_id: userId }).lean();
  const personalized = me?.personalization !== false;
  const interests = personalized ? [...(me?.interests || []), ...(me?.skills || [])] : [];
  const terms = tokens(interests.join(' '));
  const [following, feedback, ownLikes, ownSaves] = await Promise.all([
    Follow.find({ follower_id: userId }).select('following_id').lean(),
    RecommendationFeedback.find({ user_id: userId, expires_at: { $gt: new Date() } }).select('resource_id resource_type').lean(),
    personalized ? Like.find({ user_id: userId }).sort({ created_at: -1 }).limit(100).lean() : [],
    personalized ? SavedPost.find({ user_id: userId }).sort({ created_at: -1 }).limit(100).lean() : [],
  ]);
  const followingIds = following.map(f => f.following_id), hidden = feedback.map(f => f.resource_id);
  const limit = Math.floor(socialConfig.candidates / 2);
  const [posts, people] = await Promise.all([
    type !== 'people' ? candidates(Post, { $and: [await scope('posts', userId), { user_id: { $ne: userId }, id: { $nin: [...hidden, ...ownLikes.map(l => l.post_id), ...ownSaves.map(s => s.post_id)] } }] }, terms, limit) : [],
    type !== 'posts' ? candidates(Profile, { $and: [await profileScope(userId), { user_id: { $nin: [userId, ...followingIds, ...hidden] } }] }, terms, limit) : [],
  ]);
  const rows = [...posts.map(data => ({ type: 'post', data })), ...people.map(data => ({ type: 'profile', data }))];
  const prompt = interests.length ? `Find people and posts about ${interests.join(', ')}. ${me?.bio || ''}` : personalized ? me?.bio?.trim() : '';
  const vector = prompt ? await queryEmbedding(prompt, userId) : null, embeddingMap = await vectors(rows);
  const activity = personalized ? await AnalyticsEvent.aggregate([{ $match: { actor_id: userId, active: true, event_type: { $in: ['like', 'comment', 'share', 'save'] } } }, { $sort: { occurred_at: -1 } }, { $limit: 500 }, { $group: { _id: '$owner_id', count: { $sum: 1 } } }]) : [];
  const affinity = new Map(activity.map(a => [a._id, a.count])), maxAffinity = Math.max(1, ...affinity.values());
  const mutuals = followingIds.length ? await Follow.aggregate([{ $match: { follower_id: { $in: followingIds }, following_id: { $in: rows.map(r => r.data.user_id) } } }, { $group: { _id: '$following_id', count: { $sum: 1 } } }]) : [];
  const mutualMap = new Map(mutuals.map(m => [m._id, m.count]));
  const seedPosts = ownLikes.slice(0, 30).map(l => l.post_id), blocked = await blockedIds(userId);
  const peers = personalized && seedPosts.length >= 2 ? await Like.aggregate([{ $match: { post_id: { $in: seedPosts }, user_id: { $nin: [userId, ...blocked] } } }, { $group: { _id: '$user_id', shared: { $sum: 1 } } }, { $match: { shared: { $gte: 2 } } }, { $sort: { shared: -1 } }, { $limit: 50 }]) : [];
  const collaborative = peers.length ? await Like.aggregate([{ $match: { user_id: { $in: peers.map(p => p._id) }, post_id: { $in: posts.map(p => p.id) } } }, { $group: { _id: '$post_id', count: { $sum: 1 } } }]) : [];
  const collaborativeMap = new Map(collaborative.map(p => [p._id, p.count / peers.length]));
  const weights = socialConfig.recommendation, denominator = Object.values(weights).reduce((sum, value) => sum + value, 0) || 1;
  const entries = rows.map(({ type: kind, data }) => {
    const resourceId = kind === 'profile' ? data.user_id : data.id, words = tokens(kind === 'profile' ? profileText(data) : data.caption || '');
    const components = { semantic: cosine(vector, embeddingMap.get(resourceId)), interest: overlap(terms, words), interaction: personalized ? Math.max((affinity.get(data.user_id) || 0) / maxAffinity, collaborativeMap.get(resourceId) || 0) : 0,
      social: personalized ? Math.min(1, ((mutualMap.get(data.user_id) || 0) + Number(followingIds.includes(data.user_id))) / Math.max(1, followingIds.length)) : 0,
      recency: 1 / (1 + Math.max(0, Date.now() - +new Date(data.created_at)) / (30 * 86400000)) };
    const matched = interests.find(interest => overlap(tokens(interest), words) > 0);
    return { type: kind, id: resourceId, score: Object.entries(components).reduce((sum, [key, score]) => sum + weights[key] * Math.max(0, Math.min(1, score)), 0) / denominator,
      components, reason: matched ? `Based on your interest in ${matched}` : components.semantic > .4 ? 'Similar to your interests' : components.interaction > 0 ? 'Based on your recent interactions' : components.social > 0 ? 'Connected to your circle' : 'Discover a new voice in the community' };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { entries, meta: { mode: vector ? 'hybrid' : 'interests-and-activity', cold_start: !interests.length && !activity.length, personalized, candidate_limit: socialConfig.candidates, weights } };
}

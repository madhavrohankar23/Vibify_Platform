import { Post, Profile } from '../models/index.js';
import { scope, blockedIds } from './access.js';
import { socialConfig, tokens } from './social-config.js';

export function engagementLookups(blocked = []) {
  return ['likes', 'comments', 'shares', 'saved_posts'].flatMap((from, index) => [
    { $lookup: { from, let: { post: '$id', owner: '$user_id' }, pipeline: [
      { $match: { user_id: { $nin: blocked }, $expr: { $and: [{ $eq: ['$post_id', '$$post'] }, { $ne: ['$user_id', '$$owner'] }] } } },
      { $group: { _id: '$user_id' } }, { $count: 'count' },
    ], as: `eng${index}` } },
    { $addFields: { [from]: { $ifNull: [{ $first: `$eng${index}.count` }, 0] } } },
    { $unset: `eng${index}` },
  ]);
}
export async function trendingPipeline(userId, days, category, personalized, now = new Date()) {
  const profile = personalized ? await Profile.findOne({ user_id: userId }).select('interests skills personalization').lean() : null;
  const interests = profile?.personalization ? tokens([...(profile.interests || []), ...(profile.skills || [])].join(' ')) : [];
  const weights = socialConfig.trending;
  const blocked = await blockedIds(userId);
  return [
    { $match: { $and: [await scope('posts', userId), { created_at: { $gte: new Date(+now - days * 86400000), $lte: now } }, ...(category !== 'all' ? [{ category }] : [])] } },
    { $sort: { created_at: -1, _id: -1 } }, { $limit: socialConfig.candidates },
    ...engagementLookups(blocked),
    { $lookup: { from: 'analytics_events', let: { post: '$id' }, pipeline: [
      { $match: { active: true, actor_id: { $nin: blocked }, event_type: { $in: ['like', 'comment', 'share', 'save'] }, $expr: { $eq: ['$resource_id', '$$post'] } } },
      { $group: { _id: '$actor_id' } }, { $count: 'count' },
    ], as: 'unique' } },
    { $addFields: {
      ageHours: { $max: [0, { $divide: [{ $subtract: [now, '$created_at'] }, 3600000] }] },
      engagement: { $add: ['$likes', { $multiply: ['$comments', weights.comment] }, { $multiply: ['$shares', weights.share] }, { $multiply: ['$saved_posts', weights.save] }, { $multiply: ['$likes', weights.like - 1] }] },
      uniqueCount: { $ifNull: [{ $first: '$unique.count' }, 0] },
      relevance: interests.length ? { $divide: [{ $size: { $setIntersection: [{ $ifNull: ['$search_tokens', []] }, interests] } }, interests.length] } : 0,
    } },
    { $addFields: { baselineScore: { $divide: ['$engagement', { $pow: [{ $add: ['$ageHours', 2] }, weights.decay] }] },
      uniqueRatio: { $min: [1, { $divide: ['$uniqueCount', { $max: [1, { $add: ['$likes', '$comments', '$shares', '$saved_posts'] }] }] }] } } },
    { $addFields: { score: { $multiply: ['$baselineScore', { $add: [1, { $multiply: [weights.unique, '$uniqueRatio'] }, { $multiply: [weights.relevance, '$relevance'] }] }] } } },
    { $sort: { score: -1, created_at: -1, id: 1 } },
    { $project: { _id: 0, id: 1, score: 1, baselineScore: 1, likes: 1, comments: 1, shares: 1, saved_posts: 1, uniqueCount: 1, hashtags: 1, category: 1 } },
  ];
}
export async function getTrending(userId, days, category, personalized) {
  const rows = await Post.aggregate(await trendingPipeline(userId, days, category, personalized)).option({ maxTimeMS: 5000 });
  const tags = new Map(), topics = new Map();
  for (const row of rows) {
    for (const tag of row.hashtags || []) tags.set(tag, (tags.get(tag) || 0) + 1);
    topics.set(row.category || 'general', (topics.get(row.category || 'general') || 0) + 1);
  }
  const summarize = map => [...map].map(([name, posts]) => ({ name, posts })).sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name)).slice(0, 12);
  return { entries: rows.map(row => ({ type: 'post', id: row.id, score: row.score, metrics: { likes: row.likes, comments: row.comments, shares: row.shares, saves: row.saved_posts, unique: row.uniqueCount }, reason: 'Ranked by distinct engagement and recency' })),
    meta: { hashtags: summarize(tags), topics: summarize(topics), candidate_limit: socialConfig.candidates, formula: '(L + 3C + 5Sh + 4Sv) / (hours + 2)^1.5', weights: socialConfig.trending } };
}

import { AnalyticsEvent, JobState } from '../models/social.js';
import { Follow } from '../models/index.js';
export async function creatorAnalytics(userId, days, now = new Date()) {
  const start = new Date(now); start.setUTCHours(0, 0, 0, 0); start.setUTCDate(start.getUTCDate() - days + 1);
  const previous = new Date(+start - days * 86400000);
  const summary = match => [{ $match: match }, { $group: { _id: '$event_type', count: { $sum: 1 } } }];
  const [result] = await AnalyticsEvent.aggregate([
    { $match: { owner_id: userId, active: true, occurred_at: { $gte: previous, $lte: now } } },
    // Repeated comments by one person on one post/day contribute once to quality metrics.
    { $group: { _id: { $cond: [{ $in: ['$event_type', ['impression', 'profile_view']] }, '$dedupe_key', { type: '$event_type', actor: '$actor_id', resource: '$resource_id', day: { $dateTrunc: { date: '$occurred_at', unit: 'day' } } }] }, record: { $first: '$$ROOT' } } },
    { $replaceRoot: { newRoot: '$record' } },
    { $facet: {
      current: summary({ occurred_at: { $gte: start } }), previous: summary({ occurred_at: { $lt: start } }),
      reach: [{ $match: { occurred_at: { $gte: start }, event_type: 'impression' } }, { $group: { _id: '$actor_id' } }, { $count: 'count' }],
      daily: [{ $match: { occurred_at: { $gte: start } } }, { $group: { _id: { $dateTrunc: { date: '$occurred_at', unit: 'day' } }, impressions: { $sum: { $cond: [{ $eq: ['$event_type', 'impression'] }, 1, 0] } }, interactions: { $sum: { $cond: [{ $in: ['$event_type', ['like', 'comment', 'share', 'save']] }, 1, 0] } }, followers: { $sum: { $switch: { branches: [{ case: { $eq: ['$event_type', 'follow'] }, then: 1 }, { case: { $eq: ['$event_type', 'unfollow'] }, then: -1 }], default: 0 } } } } }, { $sort: { _id: 1 } }],
      activity: [{ $match: { occurred_at: { $gte: start }, event_type: { $in: ['impression', 'story_view'] } } }, { $bucket: { groupBy: { $hour: '$occurred_at' }, boundaries: [0, 6, 12, 18, 24], default: 'other', output: { count: { $sum: 1 }, averageHour: { $avg: { $hour: '$occurred_at' } } } } }],
      top: [{ $match: { occurred_at: { $gte: start }, event_type: { $in: ['impression', 'like', 'comment', 'share', 'save'] } } }, { $group: { _id: '$resource_id', impressions: { $sum: { $cond: [{ $eq: ['$event_type', 'impression'] }, 1, 0] } }, interactions: { $sum: { $cond: [{ $ne: ['$event_type', 'impression'] }, 1, 0] } } } }, { $sort: { interactions: -1, impressions: -1, _id: 1 } }, { $limit: 10 }, { $lookup: { from: 'posts', localField: '_id', foreignField: 'id', as: 'post' } }, { $unwind: '$post' }, { $match: { 'post.user_id': userId } }, { $project: { _id: 0, id: '$_id', caption: '$post.caption', image_url: '$post.image_url', impressions: 1, interactions: 1 } }],
    } },
  ]).option({ maxTimeMS: 5000, allowDiskUse: true });
  const counts = list => Object.fromEntries((list || []).map(row => [row._id, row.count]));
  const current = counts(result.current), prior = counts(result.previous);
  const interactions = ['like', 'comment', 'share', 'save'].reduce((n, key) => n + (current[key] || 0), 0);
  const tracking = await JobState.findOne({ name: 'schema_v2' }).lean();
  const historyComplete = tracking?.created_at <= previous;
  const growth = Object.fromEntries(['impression', 'profile_view', 'like', 'comment', 'share', 'save'].map(key => [key, historyComplete && prior[key] > 0 ? ((current[key] || 0) - prior[key]) / prior[key] * 100 : null]));
  const daily = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(now); date.setUTCHours(0, 0, 0, 0); date.setUTCDate(date.getUTCDate() - days + i + 1);
    const row = result.daily.find(d => +d._id === +date);
    daily.push({ date: date.toISOString().slice(0, 10), impressions: row?.impressions || 0, interactions: row?.interactions || 0, followers: row?.followers || 0 });
  }
  return { days, timezone: 'UTC', tracking_since: tracking?.created_at || null, metrics: {
    profileViews: current.profile_view || 0, impressions: current.impression || 0, reach: result.reach[0]?.count || 0,
    likes: current.like || 0, comments: current.comment || 0, shares: current.share || 0, saves: current.save || 0,
    interactions, engagementRate: current.impression ? interactions / current.impression * 100 : 0,
    followers: await Follow.countDocuments({ following_id: userId }), followerGrowth: (current.follow || 0) - (current.unfollow || 0),
    storyViews: current.story_view || 0, storyCompletions: current.story_complete || 0, storyCompletionRate: current.story_view ? (current.story_complete || 0) / current.story_view * 100 : 0,
  }, growth, daily, activity: result.activity, topPosts: result.top, previous: prior };
}

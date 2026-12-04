import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { connectDatabase, mongoose } from '../db.js';
import { User, Profile, Post, Like, ensureIndexes } from '../models/index.js';
import { AnalyticsEvent, JobState } from '../models/social.js';
import { search, recommendations } from '../services/discovery.js';
import { getTrending, trendingPipeline } from '../services/trending.js';
import { creatorAnalytics } from '../services/analytics.js';
import { searchTokens } from '../services/social-config.js';
process.env.EMBEDDINGS_ENABLED = 'false';
const database = `vibify_benchmark_${randomUUID().replaceAll('-', '')}`;
await connectDatabase(`mongodb://127.0.0.1:27017/${database}`);
try {
  await ensureIndexes();
  const users = Array.from({ length: 100 }, () => ({ id: randomUUID() })); await User.insertMany(users);
  await Profile.insertMany(users.map((u, i) => ({ user_id: u.id, username: `benchmark_${i}`, display_name: `Creator ${i}`, interests: ['astronomy', 'art'], skills: ['React'], bio: 'Astronomy artist', search_tokens: searchTokens(`benchmark_${i} astronomy art React`) })));
  const posts = Array.from({ length: 5000 }, (_, i) => ({ id: randomUUID(), user_id: users[i % 100].id, image_url: '/benchmark-fixture-only', caption: `Astronomy post ${i} #space`, hashtags: ['space'], category: 'technology', owner_private: false, search_tokens: searchTokens(`Astronomy post ${i}`), created_at: new Date(Date.now() - i * 1000) }));
  await Post.insertMany(posts);
  await Like.insertMany(posts.map((p, i) => ({ post_id: p.id, user_id: users[(i + 1) % 100].id })));
  await JobState.create({ name: 'schema_v2', created_at: new Date(Date.now() - 200 * 86400000) });
  await AnalyticsEvent.insertMany(Array.from({ length: 10000 }, (_, i) => ({ dedupe_key: `benchmark:${i}`, event_type: i % 3 ? 'impression' : 'like', owner_id: users[0].id, actor_id: users[i % 99 + 1].id, resource_id: posts[(i % 50) * 100].id, occurred_at: new Date(Date.now() - i * 600000) })));
  const measures = [];
  const measure = async (name, fn, count) => { const begin = performance.now(), result = await fn(); measures.push({ name, milliseconds: Math.round((performance.now() - begin) * 100) / 100, returned: count(result) }); };
  await measure('keyword search: 5,000 posts / 100 profiles', () => search(users[1].id, 'astronomy', 'all', false), r => r.entries.length);
  await measure('recommendations: 5,000 posts / 100 profiles', () => recommendations(users[1].id), r => r.entries.length);
  await measure('trending aggregation: 5,000 posts / 5,000 likes', () => getTrending(users[1].id, 7, 'all', false), r => r.entries.length);
  await measure('analytics aggregation: 10,000 events', () => creatorAnalytics(users[0].id, 90), r => r.daily.length);
  const explain = await Post.find({ search_tokens: 'astronomy', owner_private: false }).sort({ created_at: -1 }).limit(100).explain('executionStats');
  const pipelinePlan = await Post.aggregate(await trendingPipeline(users[1].id, 7, 'all', false)).explain('executionStats');
  const report = { generated_at: new Date(), database, isolated: true, fixtures: { users: 100, posts: 5000, likes: 5000, analytics: 10000 }, measures, searchPlan: { indexed: JSON.stringify(explain.queryPlanner.winningPlan).includes('IXSCAN'), returned: explain.executionStats.nReturned, documentsExamined: explain.executionStats.totalDocsExamined, keysExamined: explain.executionStats.totalKeysExamined }, trendingPlanIndexed: JSON.stringify(pipelinePlan).includes('IXSCAN') };
  await fs.mkdir('artifacts', { recursive: true }); await fs.writeFile('artifacts/v2-query-performance.json', JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
} finally {
  if (mongoose.connection.name === database && /^vibify_benchmark_[a-f0-9]{32}$/.test(database)) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

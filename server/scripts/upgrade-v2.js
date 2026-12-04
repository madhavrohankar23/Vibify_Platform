import path from 'node:path';
import { connectDatabase, mongoose } from '../db.js';
import { Profile, Post, Story, Follow, ensureIndexes } from '../models/index.js';
import { StoryCleanup, JobState, Notification } from '../models/social.js';
import { postFields, searchTokens, profileText } from '../services/social-config.js';
import { queueEmbedding } from '../services/tracking.js';

export async function upgradeV2() {
  // Seed cleanup records before enabling TTL, so expiration cannot orphan media.
  for (const Model of Object.values(mongoose.models)) await Model.createCollection();
  for await (const story of Story.find().lean().cursor({ batchSize: 100 })) {
    const profile = await Profile.findOne({ user_id: story.user_id }).select('is_private').lean();
    await Story.updateOne({ id: story.id }, { $set: { owner_private: !!profile?.is_private, media_type: story.media_type || 'image', visibility: story.visibility || 'public' } }, { timestamps: false });
    await StoryCleanup.updateOne({ story_id: story.id }, { $setOnInsert: { owner_id: story.user_id, media_url: story.image_url, due_at: story.expires_at } }, { upsert: true });
  }
  for await (const profile of Profile.find().lean().cursor({ batchSize: 100 })) {
    await Profile.updateOne({ id: profile.id }, { $set: { search_tokens: searchTokens(profileText(profile)), interests: profile.interests || [], skills: profile.skills || [], personalization: profile.personalization ?? true } }, { timestamps: false });
    await Post.updateMany({ user_id: profile.user_id }, { $set: { owner_private: !!profile.is_private } }, { timestamps: false });
    await queueEmbedding('profile', profile);
  }
  for await (const post of Post.find().lean().cursor({ batchSize: 100 })) {
    await Post.updateOne({ id: post.id }, { $set: { ...postFields(post), category: post.category || 'general' } }, { timestamps: false });
    await queueEmbedding('post', post);
  }
  for await (const follow of Follow.find().lean().cursor({ batchSize: 100 })) {
    const profile = await Profile.findOne({ user_id: follow.following_id }).select('last_notifications_read_at').lean();
    await Notification.updateOne({ dedupe_key: `follows:${follow.id}` }, { $setOnInsert: { user_id: follow.following_id, actor_id: follow.follower_id, kind: 'follow', resource_type: 'profiles', resource_id: follow.follower_id, created_at: follow.created_at, read_at: follow.created_at <= profile?.last_notifications_read_at ? profile.last_notifications_read_at : null } }, { upsert: true, timestamps: false });
  }
  await ensureIndexes();
  await JobState.updateOne({ name: 'schema_v2' }, { $setOnInsert: { last_run: new Date(), data: { version: 2, topology: 'standalone-compatible' } } }, { upsert: true });
  return { version: 2, profiles: await Profile.countDocuments(), posts: await Post.countDocuments(), stories: await Story.countDocuments() };
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server/scripts/upgrade-v2.js')) {
  try { await connectDatabase(); console.log(JSON.stringify(await upgradeV2())); } finally { await mongoose.disconnect(); }
}

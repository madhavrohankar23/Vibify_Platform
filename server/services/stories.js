import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { Story, Post, Message, Profile } from '../models/index.js';
import { StoryCleanup, StoryView, StoryReaction, StoryReply } from '../models/social.js';
import { mongoose } from '../db.js';
import { bucket, validateMediaReference } from './media.js';
import { scope } from './access.js';
import { fail } from '../middleware/security.js';
import { publish } from './events.js';

export async function prepareStory(data, userId) {
  if (await Story.countDocuments({ user_id: userId, expires_at: { $gt: new Date() } }) >= 30) throw fail(429, 'You can share up to 30 active stories.');
  data.media_type ||= 'image'; data.visibility ||= 'public'; data.id = randomUUID(); data.expires_at = new Date(Date.now() + 86400000);
  data.owner_private = !!(await Profile.findOne({ user_id: userId }).select('is_private').lean())?.is_private;
  if (data.media_type === 'text') { if (!data.caption?.trim() || data.image_url) throw fail(400, 'A text story needs text and no media.'); }
  else {
    if (!data.image_url) throw fail(400, 'Upload your story media first.');
    await validateMediaReference(data.image_url, userId);
    const file = await mongoose.connection.db.collection('media.files').findOne({ _id: new ObjectId(data.image_url.split('/').at(-1)) });
    if (file.metadata.bucket !== 'stories' || !file.metadata.contentType?.startsWith(data.media_type + '/')) throw fail(400, 'Story media does not match its type.');
    await mongoose.connection.db.collection('media.files').updateOne({ _id: file._id }, { $set: { 'metadata.expires_at': data.expires_at } });
  }
  await StoryCleanup.updateOne({ story_id: data.id }, { $setOnInsert: { owner_id: userId, media_url: data.image_url, due_at: data.expires_at } }, { upsert: true });
  return data;
}
export async function requireStory(id, userId) {
  const story = await Story.findOne({ $and: [{ id }, await scope('stories', userId)] }).lean();
  if (!story) throw fail(404, 'Story has expired or is not accessible.');
  return story;
}
export async function cleanupStories(now = new Date()) {
  const jobs = await StoryCleanup.find({ due_at: { $lte: now } }).sort({ due_at: 1 }).limit(100).lean();
  for (const job of jobs) {
    const active = await Story.exists({ id: job.story_id, expires_at: { $gt: now } });
    if (active) continue;
    await Story.deleteOne({ id: job.story_id, expires_at: { $lte: now } });
    await Promise.all([StoryView.deleteMany({ story_id: job.story_id }), StoryReaction.deleteMany({ story_id: job.story_id }), StoryReply.deleteMany({ story_id: job.story_id })]);
    if (job.media_url && /^\/api\/media\/[a-f0-9]{24}$/.test(job.media_url)) {
      const referenced = await Story.exists({ image_url: job.media_url }) || await Post.exists({ image_url: job.media_url }) || await Message.exists({ $or: [{ image_url: job.media_url }, { audio_url: job.media_url }] });
      if (!referenced) {
        const file = await bucket().find({ _id: new ObjectId(job.media_url.split('/').at(-1)), 'metadata.owner': job.owner_id, 'metadata.bucket': 'stories' }).next();
        if (file) await bucket().delete(file._id);
      }
    }
    await StoryCleanup.deleteOne({ id: job.id });
    publish('stories', 'DELETE', {}, { id: job.story_id, user_id: job.owner_id });
  }
  // Uploads abandoned before a story was created also expire; never touch other buckets.
  const abandoned = await mongoose.connection.db.collection('media.files').find({ 'metadata.bucket': 'stories', 'metadata.expires_at': { $lte: now } }).limit(100).toArray();
  for (const file of abandoned) {
    const url = `/api/media/${file._id}`;
    if (!await Story.exists({ image_url: url }) && !await Post.exists({ image_url: url }) && !await Message.exists({ $or: [{ image_url: url }, { audio_url: url }] })) await bucket().delete(file._id);
  }
  return { cleaned: jobs.length };
}

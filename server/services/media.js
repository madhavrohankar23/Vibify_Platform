import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GridFSBucket, ObjectId } from 'mongodb';
import { mongoose } from '../db.js';
import { Message, Post, Story } from '../models/index.js';
import { scope, blockedIds } from './access.js';
import { fail } from '../middleware/security.js';
export const bucket = () => new GridFSBucket(mongoose.connection.db, { bucketName: 'media' });
export const mediaUrl = id => `/api/media/${id}`;
export async function storeMedia(buffer, filename, metadata) {
  const stream = bucket().openUploadStream(filename, { metadata });
  try { await pipeline(Readable.from(buffer), stream); } catch (error) { await stream.abort().catch(() => {}); throw error; }
  return mediaUrl(stream.id.toString());
}
export async function canReadFile(file, userId) {
  if (file.metadata?.bucket === 'stories' && file.metadata.expires_at && file.metadata.expires_at <= new Date()) return false;
  if ((await blockedIds(userId)).includes(file.metadata?.owner)) return false;
  if (file.metadata?.owner === userId) return true;
  if (file.metadata?.bucket === 'avatars') return true;
  const url = mediaUrl(file._id.toString());
  if (await Post.exists({ $and: [{ image_url: url }, await scope('posts', userId)] })) return true;
  if (await Post.exists({ image_url: url })) return false;
  if (await Story.exists({ $and: [{ image_url: url }, await scope('stories', userId)] })) return true;
  if (await Story.exists({ image_url: url })) return false;
  return !!await Message.exists({ $and: [{ $or: [{ image_url: url }, { audio_url: url }] }, await scope('messages', userId)] });
}
export async function validateMediaReference(url, userId, allowShared = false) {
  const match = /^\/api\/media\/([a-f0-9]{24})(?:\?t=\d+)?$/.exec(url);
  if (!match) throw fail(400, 'Upload media before attaching it');
  const file = await mongoose.connection.db.collection('media.files').findOne({ _id: new ObjectId(match[1]) });
  if (!file || (file.metadata?.owner !== userId && !(allowShared && await canReadFile(file, userId)))) throw fail(403, 'Media is not accessible');
}

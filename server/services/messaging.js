import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Message, Conversation, Post, serialize } from '../models/index.js';
import { Share } from '../models/social.js';
import { requireConversation, scope } from './access.js';
import { validateMediaReference } from './media.js';
import { recordChange } from './tracking.js';
import { fail } from '../middleware/security.js';
export const messageInput = z.object({ conversation_id: z.uuid(), request_id: z.uuid().optional(), content: z.string().trim().min(1).max(10000), type: z.enum(['text', 'voice', 'image']).optional(), audio_url: z.string().max(2000).nullable().optional(), image_url: z.string().max(2000).nullable().optional(), shared_post_id: z.uuid().optional() }).strict();
export async function sendMessage(userId, input) {
  const data = messageInput.parse(input);
  const conversation = await requireConversation(data.conversation_id, userId);
  data.request_id ||= randomUUID(); data.sender_id = userId; data.type ||= 'text';
  const previous = await Message.findOne({ sender_id: userId, request_id: data.request_id }).lean();
  const equivalent = row => ['conversation_id', 'content', 'type', 'image_url', 'audio_url', 'shared_post_id'].every(key => (row[key] || null) === (data[key] || null));
  if (previous) { if (!equivalent(previous)) throw fail(409, 'This request ID was already used.'); return serialize(previous); }
  if (data.type === 'image' && !data.image_url || data.type === 'voice' && !data.audio_url) throw fail(400, 'Message media is required');
  for (const key of ['image_url', 'audio_url']) if (data[key]) await validateMediaReference(data[key], userId, true);
  if (data.shared_post_id) {
    const recipient = conversation.user1_id === userId ? conversation.user2_id : conversation.user1_id;
    for (const reader of [userId, recipient]) if (!await Post.exists({ $and: [{ id: data.shared_post_id }, await scope('posts', reader)] })) throw fail(403, 'That post cannot be shared with this conversation.');
  }
  let message;
  try { message = await Message.create(data); }
  catch (error) { if (error.code !== 11000) throw error; const duplicate = await Message.findOne({ sender_id: userId, request_id: data.request_id }).lean(); if (!duplicate || !equivalent(duplicate)) throw fail(409, 'This request ID was already used.'); return serialize(duplicate); }
  const conv = await Conversation.findOneAndUpdate({ id: conversation.id }, { updated_at: new Date() }, { returnDocument: 'after' });
  await recordChange('messages', 'INSERT', serialize(message)); await recordChange('conversations', 'UPDATE', serialize(conv));
  if (data.shared_post_id) {
    const share = await Share.findOneAndUpdate({ user_id: userId, post_id: data.shared_post_id }, { $setOnInsert: { user_id: userId, post_id: data.shared_post_id } }, { upsert: true, returnDocument: 'after' });
    await recordChange('shares', 'INSERT', serialize(share));
  }
  return serialize(message);
}
export async function acknowledgeMessages(userId, conversationId, ids, read = false) {
  await requireConversation(z.uuid().parse(conversationId), userId);
  const parsed = z.array(z.uuid()).min(1).max(100).parse(ids), now = new Date();
  const filter = { id: { $in: parsed }, conversation_id: conversationId, sender_id: { $ne: userId }, [read ? 'read_at' : 'delivered_at']: null };
  const messages = await Message.find(filter).limit(100);
  for (const message of messages) {
    const old = serialize(message); message.delivered_at ||= now; if (read) message.read_at = now;
    await message.save(); await recordChange('messages', 'UPDATE', serialize(message), old);
  }
  return { ok: true, count: messages.length };
}

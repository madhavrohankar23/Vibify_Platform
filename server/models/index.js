import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
const str = (max = 2000) => ({ type: String, maxlength: max });
const reference = { type: String, required: true, index: true };
export function model(name, fields, indexes = []) {
  const schema = new mongoose.Schema({ id: { type: String, default: randomUUID, unique: true, immutable: true }, ...fields }, {
    collection: name, strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false,
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  });
  for (const [keys, options] of indexes) schema.index(keys, options || {});
  return mongoose.model(name, schema);
}
export const User = model('users', {
  email: { type: String, lowercase: true, trim: true, maxlength: 254 },
  password_hash: { type: String, select: false },
  google_sub: String, needs_claim: { type: Boolean, default: false },
}, [[{ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } }], [{ google_sub: 1 }, { unique: true, partialFilterExpression: { google_sub: { $type: 'string' } } }]]);
export const Profile = model('profiles', {
  user_id: { ...reference, unique: true }, username: { type: String, required: true, lowercase: true, trim: true, minlength: 3, maxlength: 40, match: /^[a-z0-9._]+$/, unique: true },
  display_name: { ...str(100), default: '' }, avatar_url: str(), bio: { ...str(), default: '' }, website: { ...str(300), default: '' },
  is_private: { type: Boolean, default: false }, last_seen_at: Date, last_notifications_read_at: { type: Date, default: Date.now },
  interests: { type: [String], default: [] }, skills: { type: [String], default: [] },
  personalization: { type: Boolean, default: true }, search_tokens: { type: [String], default: [] },
}, [[{ display_name: 1 }], [{ search_tokens: 1, updated_at: -1 }], [{ is_private: 1, updated_at: -1 }]]);
export const Post = model('posts', { user_id: reference, image_url: { type: String, required: true, maxlength: 2000 }, caption: { ...str(5000), default: '' }, location: { ...str(200), default: '' } }, [[{ user_id: 1, created_at: -1 }], [{ created_at: -1 }], [{ caption: 'text' }]]);
Post.schema.add({ hashtags: { type: [String], default: [] }, search_tokens: { type: [String], default: [] }, category: { type: String, default: 'general' }, owner_private: { type: Boolean, default: false } });
Post.schema.index({ search_tokens: 1, created_at: -1 }); Post.schema.index({ hashtags: 1, created_at: -1 });
Post.schema.index({ category: 1, created_at: -1 }); Post.schema.index({ owner_private: 1, created_at: -1 });
Post.recompileSchema();
export const Like = model('likes', { user_id: reference, post_id: reference }, [[{ user_id: 1, post_id: 1 }, { unique: true }], [{ post_id: 1, created_at: -1 }]]);
export const SavedPost = model('saved_posts', { user_id: reference, post_id: reference }, [[{ user_id: 1, post_id: 1 }, { unique: true }]]);
export const Comment = model('comments', { user_id: reference, post_id: reference, parent_id: String, text: { type: String, required: true, maxlength: 5000 } }, [[{ post_id: 1, created_at: 1 }]]);
export const Follow = model('follows', { follower_id: reference, following_id: reference }, [[{ follower_id: 1, following_id: 1 }, { unique: true }]]);
export const Conversation = model('conversations', { user1_id: reference, user2_id: reference }, [[{ user1_id: 1, user2_id: 1 }, { unique: true }], [{ user1_id: 1, updated_at: -1 }], [{ user2_id: 1, updated_at: -1 }]]);
export const Message = model('messages', { conversation_id: reference, sender_id: reference, content: { type: String, required: true, maxlength: 10000 }, type: { type: String, enum: ['text', 'image', 'voice'], default: 'text' }, audio_url: str(), image_url: str(), read_at: { type: Date, default: null } }, [[{ conversation_id: 1, created_at: 1 }], [{ conversation_id: 1, read_at: 1 }]]);
Message.schema.add({ request_id: String, delivered_at: { type: Date, default: null }, shared_post_id: String });
Message.schema.index({ sender_id: 1, request_id: 1 }, { unique: true, partialFilterExpression: { request_id: { $type: 'string' } } });
Message.recompileSchema();
export const Story = model('stories', { user_id: reference, image_url: str(2000), caption: str(2000),
  media_type: { type: String, enum: ['image', 'video', 'text'], default: 'image' },
  visibility: { type: String, enum: ['public', 'followers'], default: 'public' }, owner_private: { type: Boolean, default: false },
  expires_at: { type: Date, default: () => new Date(Date.now() + 86400000) } }, [[{ expires_at: 1 }, { expireAfterSeconds: 0 }], [{ user_id: 1, created_at: -1 }], [{ owner_private: 1, expires_at: 1 }]]);
export const VibeRequest = model('vibe_requests', { from_user_id: reference, to_user_id: reference, status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' } }, [[{ from_user_id: 1, to_user_id: 1 }, { unique: true }], [{ to_user_id: 1, status: 1 }]]);
export const Session = model('sessions', { token_hash: { type: String, unique: true }, user_id: reference, expires_at: Date }, [[{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const Reset = model('password_resets', { token_hash: { type: String, unique: true }, user_id: reference, expires_at: Date }, [[{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const OAuthState = model('oauth_states', { token_hash: { type: String, unique: true }, verifier: String, expires_at: Date }, [[{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const AiMessage = model('ai_messages', { user_id: reference, role: { type: String, enum: ['user', 'assistant'] }, content: str(40000) }, [[{ user_id: 1, created_at: 1 }]]);
// Save completed exchanges atomically, including on standalone MongoDB.
// ai_messages remains readable for conversations saved before this upgrade.
export const AiTurn = model('ai_turns', {
  user_id: reference, request_id: { type: String, required: true },
  question: { type: String, required: true, maxlength: 10000 },
  answer: { type: String, required: true, maxlength: 40000 },
}, [[{ user_id: 1, request_id: 1 }, { unique: true }], [{ user_id: 1, created_at: -1 }]]);
export const resources = { profiles: Profile, posts: Post, likes: Like, comments: Comment, follows: Follow, conversations: Conversation, messages: Message, stories: Story, vibe_requests: VibeRequest, saved_posts: SavedPost };
export async function ensureIndexes() {
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    if (model.collection.name === 'stories') {
      const old = (await model.collection.indexes()).find(index => index.key.expires_at === 1 && Object.keys(index.key).length === 1);
      if (old && old.expireAfterSeconds !== 0) await mongoose.connection.db.command({ collMod: 'stories', index: { name: old.name, expireAfterSeconds: 0 } });
    }
    await model.createIndexes();
  }
  await mongoose.connection.db.collection('media.files').createIndex({ 'metadata.sourceUrl': 1 }, { unique: true, partialFilterExpression: { 'metadata.sourceUrl': { $type: 'string' } } });
  await mongoose.connection.db.collection('media.files').createIndex({ 'metadata.owner': 1, 'metadata.bucket': 1 });
}
export function serialize(doc) { const value = doc?.toObject ? doc.toObject() : { ...doc }; delete value._id; delete value.password_hash; return value; }

import { model } from './index.js';
const ref = { type: String, required: true };
const str = max => ({ type: String, maxlength: max });
export const Block = model('blocks', { user_id: ref, blocked_id: ref }, [[{ user_id: 1, blocked_id: 1 }, { unique: true }], [{ blocked_id: 1, user_id: 1 }]]);
export const Share = model('shares', { user_id: ref, post_id: ref }, [[{ user_id: 1, post_id: 1 }, { unique: true }], [{ post_id: 1, created_at: -1 }]]);
export const StoryView = model('story_views', { story_id: ref, user_id: ref, owner_id: ref, completed_at: Date, expires_at: Date }, [[{ story_id: 1, user_id: 1 }, { unique: true }], [{ user_id: 1, story_id: 1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const StoryReaction = model('story_reactions', { story_id: ref, user_id: ref, owner_id: ref, reaction: str(16), expires_at: Date }, [[{ story_id: 1, user_id: 1 }, { unique: true }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const StoryReply = model('story_replies', { story_id: ref, user_id: ref, owner_id: ref, request_id: ref, text: str(2000), expires_at: Date }, [[{ user_id: 1, request_id: 1 }, { unique: true }], [{ story_id: 1, created_at: 1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const StoryCleanup = model('story_cleanup', { story_id: { ...ref, unique: true }, owner_id: ref, media_url: str(2000), due_at: { type: Date, required: true } }, [[{ due_at: 1 }]]);
export const AnalyticsEvent = model('analytics_events', {
  dedupe_key: { ...ref, unique: true }, event_type: { type: String, required: true, enum: ['impression', 'profile_view', 'like', 'comment', 'share', 'save', 'follow', 'unfollow', 'story_view', 'story_complete'] },
  actor_id: ref, owner_id: ref, resource_id: ref, session_id: String, active: { type: Boolean, default: true },
  occurred_at: { type: Date, default: Date.now }, expires_at: { type: Date, default: () => new Date(Date.now() + 400 * 86400000) },
}, [[{ owner_id: 1, occurred_at: -1, event_type: 1 }], [{ actor_id: 1, occurred_at: -1 }], [{ resource_id: 1, event_type: 1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const Notification = model('notifications', {
  user_id: ref, actor_id: ref, kind: str(40), resource_type: str(40), resource_id: ref,
  dedupe_key: { ...ref, unique: true }, read_at: { type: Date, default: null },
}, [[{ user_id: 1, created_at: -1 }], [{ user_id: 1, read_at: 1 }]]);
export const LiveEvent = model('live_events', {
  event_key: { ...ref, unique: true }, table: ref, action: ref, resource_id: ref, owner_id: String,
  actor_id: String, conversation_id: String, post_id: String, recipient_id: String,
  expires_at: { type: Date, default: () => new Date(Date.now() + 7 * 86400000) },
}, [[{ created_at: -1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const Embedding = model('content_embeddings', {
  resource_type: { type: String, enum: ['post', 'profile', 'query'], required: true }, resource_id: ref, owner_id: ref,
  source_hash: ref, model: ref, version: { type: Number, default: 1 }, vector: { type: [Number], default: [] },
  status: { type: String, enum: ['pending', 'ready', 'failed'], default: 'pending' }, attempts: { type: Number, default: 0 }, retry_at: { type: Date, default: Date.now }, expires_at: Date,
}, [[{ resource_type: 1, resource_id: 1, model: 1, version: 1 }, { unique: true }], [{ status: 1, retry_at: 1 }], [{ owner_id: 1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const DiscoveryCache = model('recommendations', {
  user_id: ref, key: { ...ref, unique: true }, kind: { type: String, enum: ['search', 'match', 'trends'] },
  entries: { type: [Object], default: [] }, meta: Object, expires_at: { type: Date, required: true },
}, [[{ user_id: 1, kind: 1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const RecommendationFeedback = model('recommendation_feedback', { user_id: ref, resource_id: ref, resource_type: { type: String, enum: ['post', 'profile'] }, expires_at: { type: Date, default: () => new Date(Date.now() + 90 * 86400000) } }, [[{ user_id: 1, resource_type: 1, resource_id: 1 }, { unique: true }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const SearchHistory = model('search_history', { user_id: ref, query: { type: String, required: true, maxlength: 200 }, expires_at: { type: Date, default: () => new Date(Date.now() + 90 * 86400000) } }, [[{ user_id: 1, query: 1 }, { unique: true }], [{ user_id: 1, updated_at: -1 }], [{ expires_at: 1 }, { expireAfterSeconds: 0 }]]);
export const JobState = model('job_state', { name: { ...ref, unique: true }, cursor: String, last_run: Date, data: Object });

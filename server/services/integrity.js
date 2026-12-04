import { resources, User, AiMessage, AiTurn } from '../models/index.js';
import { Block, Share, StoryView, StoryReaction, StoryReply, StoryCleanup, AnalyticsEvent, Notification, Embedding, DiscoveryCache, RecommendationFeedback, SearchHistory } from '../models/social.js';
export async function checkIntegrity() {
  const models = { users: User, ...resources, ai_messages: AiMessage, ai_turns: AiTurn, blocks: Block, shares: Share, story_views: StoryView, story_reactions: StoryReaction, story_replies: StoryReply, story_cleanup: StoryCleanup, analytics_events: AnalyticsEvent, notifications: Notification, content_embeddings: Embedding, recommendations: DiscoveryCache, recommendation_feedback: RecommendationFeedback, search_history: SearchHistory }, ids = {}, counts = {}, errors = [];
  for (const [name, Model] of Object.entries(models)) { const docs = await Model.find().select('id').lean(); ids[name] = new Set(docs.map(d => d.id)); counts[name] = docs.length; }
  const refs = { profiles: { user_id: 'users' }, posts: { user_id: 'users' }, likes: { user_id: 'users', post_id: 'posts' }, comments: { user_id: 'users', post_id: 'posts', parent_id: 'comments' }, follows: { follower_id: 'users', following_id: 'users' }, conversations: { user1_id: 'users', user2_id: 'users' }, messages: { sender_id: 'users', conversation_id: 'conversations' }, stories: { user_id: 'users' }, vibe_requests: { from_user_id: 'users', to_user_id: 'users' }, saved_posts: { user_id: 'users', post_id: 'posts' } };
  refs.ai_messages = { user_id: 'users' }; refs.ai_turns = { user_id: 'users' };
  refs.blocks = { user_id: 'users', blocked_id: 'users' }; refs.shares = { user_id: 'users', post_id: 'posts' };
  for (const name of ['story_views', 'story_reactions', 'story_replies']) refs[name] = { user_id: 'users', owner_id: 'users' };
  refs.story_cleanup = { owner_id: 'users' }; refs.analytics_events = { actor_id: 'users', owner_id: 'users' };
  refs.notifications = { actor_id: 'users', user_id: 'users' }; refs.content_embeddings = { owner_id: 'users' };
  for (const name of ['recommendations', 'recommendation_feedback', 'search_history']) refs[name] = { user_id: 'users' };
  for (const [name, fields] of Object.entries(refs)) for await (const row of models[name].find().lean().cursor()) {
    for (const [field, target] of Object.entries(fields)) if (row[field] && !ids[target].has(row[field])) errors.push(`${name}:${row.id}.${field} has no ${target} record`);
    if (name === 'follows' && row.follower_id === row.following_id || name === 'conversations' && row.user1_id === row.user2_id || name === 'vibe_requests' && row.from_user_id === row.to_user_id) errors.push(`${name}:${row.id} has a self relationship`);
    if (name === 'messages') { const conv = await resources.conversations.findOne({ id: row.conversation_id }); if (conv && ![conv.user1_id, conv.user2_id].includes(row.sender_id)) errors.push(`messages:${row.id} sender is not a participant`); }
    if (name === 'comments' && row.parent_id) { const parent = await resources.comments.findOne({ id: row.parent_id }); if (parent && parent.post_id !== row.post_id) errors.push(`comments:${row.id} reply crosses posts`); }
  }
  return { counts, errors, valid: errors.length === 0 };
}

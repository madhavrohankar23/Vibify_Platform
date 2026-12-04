const number = (key, fallback, min = 0, max = 10000) => {
  const value = Number(process.env[key] ?? fallback);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
};
export const socialConfig = {
  candidates: number('DISCOVERY_CANDIDATE_LIMIT', 200, 20, 500),
  cacheSeconds: number('DISCOVERY_CACHE_SECONDS', 120, 10, 600),
  embeddingModel: process.env.EMBEDDING_MODEL || 'gemini-embedding-001', embeddingVersion: 1,
  embeddingBatch: number('EMBEDDING_BATCH_SIZE', 5, 1, 20),
  recommendation: { semantic: number('MATCH_SEMANTIC_WEIGHT', .4), interest: number('MATCH_INTEREST_WEIGHT', .25), interaction: number('MATCH_INTERACTION_WEIGHT', .2), social: number('MATCH_SOCIAL_WEIGHT', .1), recency: number('MATCH_RECENCY_WEIGHT', .05) },
  trending: { like: number('TREND_LIKE_WEIGHT', 1), comment: number('TREND_COMMENT_WEIGHT', 3), share: number('TREND_SHARE_WEIGHT', 5), save: number('TREND_SAVE_WEIGHT', 4), decay: number('TREND_DECAY', 1.5, .1, 5), unique: number('TREND_UNIQUE_WEIGHT', .15, 0, 1), relevance: number('TREND_RELEVANCE_WEIGHT', .1, 0, 1) },
};
export const categories = ['general', 'technology', 'art', 'education', 'music', 'food', 'travel', 'fitness', 'gaming'];
export function tokens(text = '') {
  const raw = String(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) || [];
  return [...new Set(raw.map(t => t.replace(/[.-]+$/, '')).filter(t => t.length > 1).slice(0, 100))];
}
export function searchTokens(text) {
  return [...new Set(tokens(text).flatMap(word => [word, ...Array.from({ length: Math.max(0, Math.min(word.length, 12) - 2) }, (_, i) => word.slice(0, i + 2))]))].slice(0, 250);
}
export function postFields(post) {
  return { search_tokens: searchTokens(`${post.caption || ''} ${post.location || ''}`), hashtags: [...new Set((post.caption?.match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.slice(1).toLowerCase()))].slice(0, 30) };
}
export const profileText = p => `${p.username} ${p.display_name} ${p.bio || ''} ${(p.interests || []).join(' ')} ${(p.skills || []).join(' ')}`;
export const cosine = (a, b) => { if (!a?.length || a.length !== b?.length) return 0; let dot = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return x && y ? Math.max(0, Math.min(1, dot / Math.sqrt(x * y))) : 0; };
export const overlap = (a, b) => { const x = new Set(a), y = new Set(b); return x.size && y.size ? [...x].filter(v => y.has(v)).length / Math.min(x.size, y.size) : 0; };

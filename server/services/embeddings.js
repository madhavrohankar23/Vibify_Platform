import { createHash } from 'node:crypto';
import { Embedding } from '../models/social.js';
import { Profile, Post } from '../models/index.js';
import { profileText, socialConfig } from './social-config.js';
const digest = text => createHash('sha256').update(text).digest('hex');
let unavailableUntil = 0;
export async function embedText(text, { query = false, fetchImpl = fetch } = {}) {
  if (!process.env.GEMINI_API_KEY || process.env.EMBEDDINGS_ENABLED === 'false' || Date.now() < unavailableUntil) return null;
  try {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(socialConfig.embeddingModel)}:embedContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ model: `models/${socialConfig.embeddingModel}`, content: { parts: [{ text: text.slice(0, 8000) || 'Vibify community member' }] }, taskType: query ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT', outputDimensionality: 768 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) { await response.body?.cancel(); unavailableUntil = Date.now() + 60000; return null; }
    const values = (await response.json()).embedding?.values;
    if (!Array.isArray(values) || values.length !== 768 || values.some(v => typeof v !== 'number' || !Number.isFinite(v))) return null;
    const norm = Math.sqrt(values.reduce((sum, value) => sum + value ** 2, 0));
    return norm ? values.map(value => value / norm) : null;
  } catch { unavailableUntil = Date.now() + 30000; return null; }
}
const inFlight = new Map();
export async function queryEmbedding(text, userId) {
  const key = digest(`${userId}:${text.toLowerCase().trim()}`);
  if (!inFlight.has(key)) inFlight.set(key, loadQueryEmbedding(text, userId).finally(() => inFlight.delete(key)));
  return inFlight.get(key);
}
async function loadQueryEmbedding(text, userId) {
  const resourceId = digest(`${userId}:${text.toLowerCase().trim()}`);
  const filter = { resource_type: 'query', resource_id: resourceId, model: socialConfig.embeddingModel, version: socialConfig.embeddingVersion };
  const cached = await Embedding.findOne({ ...filter, expires_at: { $gt: new Date() } }).lean();
  if (cached?.status === 'ready') return cached.vector;
  if (cached?.retry_at > new Date()) return null;
  const vector = await embedText(text, { query: true });
  await Embedding.updateOne(filter, { $set: { owner_id: userId, source_hash: resourceId, vector: vector || [], status: vector ? 'ready' : 'failed', retry_at: new Date(Date.now() + 60000), expires_at: new Date(Date.now() + 3600000) } }, { upsert: true });
  return vector;
}
export async function processEmbeddings() {
  if (!process.env.GEMINI_API_KEY || process.env.EMBEDDINGS_ENABLED === 'false') return { processed: 0 };
  const jobs = await Embedding.find({ resource_type: { $in: ['post', 'profile'] }, status: { $in: ['pending', 'failed'] }, retry_at: { $lte: new Date() } }).sort({ retry_at: 1 }).limit(socialConfig.embeddingBatch).lean();
  for (const job of jobs) {
    const row = job.resource_type === 'profile' ? await Profile.findOne({ user_id: job.resource_id }).lean() : await Post.findOne({ id: job.resource_id }).lean();
    const owner = job.resource_type === 'profile' ? row : await Profile.findOne({ user_id: job.owner_id }).select('is_private').lean();
    if (!row || !owner || owner.is_private) { await Embedding.deleteOne({ id: job.id }); continue; }
    const text = job.resource_type === 'profile' ? profileText(row) : row.caption || '';
    const hash = digest(text), vector = await embedText(text);
    // A concurrent edit/privacy change may replace or remove this job. Never resurrect it.
    await Embedding.updateOne({ id: job.id, source_hash: job.source_hash }, { $set: { source_hash: hash, vector: vector || [], status: vector ? 'ready' : 'failed', retry_at: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** Math.min(job.attempts, 6))) }, $inc: { attempts: 1 } });
  }
  return { processed: jobs.length };
}

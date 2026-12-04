import { z } from 'zod';
import { fail } from '../middleware/security.js';
const scalar = z.union([z.string().max(5000), z.number().finite(), z.boolean(), z.null()]);
const specSchema = z.object({
  fields: z.string().max(500).default('*'), filters: z.array(z.tuple([z.string(), z.enum(['eq', 'neq', 'in', 'is', 'gt', 'gte']), z.union([scalar, z.array(scalar).max(1000)])])).max(30).default([]),
  or: z.string().max(5000).optional(), search: z.string().max(200).optional(), order: z.string().optional(), ascending: z.boolean().default(false),
  limit: z.number().int().min(1).max(500).default(100), offset: z.number().int().min(0).max(1000000).default(0), count: z.boolean().default(false), head: z.boolean().default(false),
}).strict();
export const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function parseQuery(raw, model) {
  const spec = specSchema.parse(raw);
  const allowed = new Set(Object.keys(model.schema.paths).filter(p => !p.startsWith('_')));
  const field = value => { if (!allowed.has(value)) throw fail(400, 'Unknown filter field'); return value; };
  const filter = {};
  const parts = spec.filters.map(([key, op, value]) => {
    field(key);
    if (op === 'in') { if (!Array.isArray(value)) throw fail(400, 'Expected array'); return { [key]: { $in: value } }; }
    if (Array.isArray(value)) throw fail(400, 'Expected scalar');
    return { [key]: { [{ eq: '$eq', neq: '$ne', is: '$eq', gt: '$gt', gte: '$gte' }[op]]: value } };
  });
  if (spec.or) {
    // Only the finite grammar used by the application is accepted. No Mongo operators enter queries.
    const split = text => {
      let depth = 0, start = 0; const items = [];
      for (let i = 0; i < text.length; i++) { if (text[i] === '(') depth++; if (text[i] === ')') depth--; if (depth < 0 || depth > 1) throw fail(400, 'Invalid filter'); if (text[i] === ',' && depth === 0) { items.push(text.slice(start, i)); start = i + 1; } }
      if (depth) throw fail(400, 'Invalid filter'); items.push(text.slice(start)); return items;
    };
    const parse = (text, nested = false) => {
      if (!nested && text.startsWith('and(') && text.endsWith(')')) return { $and: split(text.slice(4, -1)).map(x => parse(x, true)) };
      const match = /^([a-z_0-9]+)\.eq\.([a-zA-Z0-9_-]+)$/.exec(text);
      if (!match) throw fail(400, 'Invalid filter'); return { [field(match[1])]: match[2] };
    };
    parts.push({ $or: split(spec.or).map(x => parse(x)) });
  }
  if (spec.search) {
    const fields = model.collection.name === 'profiles' ? ['username', 'display_name'] : model.collection.name === 'posts' ? ['caption', 'location'] : [];
    if (!fields.length) throw fail(400, 'Search unavailable for resource');
    parts.push({ $or: fields.map(f => ({ [f]: { $regex: escapeRegex(spec.search), $options: 'i' } })) });
  }
  if (parts.length) filter.$and = parts;
  let projection = { _id: 0 };
  if (spec.fields !== '*') { projection = { _id: 0 }; for (const f of spec.fields.split(',').map(x => x.trim())) projection[field(f)] = 1; }
  const sort = { [field(spec.order || 'created_at')]: spec.ascending ? 1 : -1, id: 1 };
  return { spec, filter, projection, sort };
}

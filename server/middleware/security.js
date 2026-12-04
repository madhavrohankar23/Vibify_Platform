import { createHash } from 'node:crypto';
import { Session, User } from '../models/index.js';
import { config } from '../config.js';
export const hash = value => createHash('sha256').update(value).digest('hex');
export const fail = (status, message) => Object.assign(new Error(message), { status });
export function protectWrites(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Vibify-Request') !== '1') return next(fail(403, 'Missing request protection header'));
  const origin = req.get('Origin');
  if (origin && origin !== config.origin) return next(fail(403, 'Origin is not allowed'));
  next();
}
export async function authenticate(req, res, next) {
  const token = req.cookies?.vibify_session;
  if (!token) throw fail(401, 'Please sign in');
  const session = await Session.findOne({ token_hash: hash(token), expires_at: { $gt: new Date() } }).lean();
  if (!session) throw fail(401, 'Session expired. Please sign in');
  const user = await User.findOne({ id: session.user_id, needs_claim: false }).lean();
  if (!user) throw fail(401, 'Please sign in');
  req.user = user; req.session = session;
  next();
}
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500;
  let message = error.message;
  if (error.name === 'ZodError') { status = 400; message = error.issues.map(e => `${e.path.join('.')}: ${e.message}`).join('; '); }
  if (error instanceof SyntaxError) { status = 400; message = 'Invalid JSON'; }
  if (['ValidationError', 'CastError', 'StrictModeError'].includes(error.name)) { status = 400; message = 'Invalid data'; }
  if (error.code === 11000) { status = 409; message = 'This record already exists'; }
  if (error.code === 'LIMIT_FILE_SIZE') { status = 413; message = 'File exceeds the 20 MB limit'; }
  if (status === 500 && /Mongo|Mongoose/.test(error.name)) { status = 503; message = 'Database temporarily unavailable'; }
  if (status >= 500) { console.error(JSON.stringify({ path: req.path, error: error.name, status })); if (status !== 503) message = 'Internal server error'; }
  res.status(status).json({ error: message });
}

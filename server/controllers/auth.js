import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import nodemailer from 'nodemailer';
import { User, Profile, Session, Reset, serialize } from '../models/index.js';
import { hash, fail } from '../middleware/security.js';
import { config } from '../config.js';
import { recordChange as publish } from '../services/tracking.js';
import { searchTokens } from '../services/social-config.js';
const emailSchema = z.string().email().max(254).transform(s => s.trim().toLowerCase());
const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(72).refine(s => Buffer.byteLength(s) <= 72, 'Password exceeds 72 bytes');
const dummyHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12);
export const publicUser = user => ({ id: user.id, email: user.email || null });
export async function createSession(user, req, res) {
  if (req.cookies?.vibify_session) await Session.deleteOne({ token_hash: hash(req.cookies.vibify_session) });
  const token = randomBytes(32).toString('base64url');
  await Session.create({ token_hash: hash(token), user_id: user.id, expires_at: new Date(Date.now() + config.sessionDays * 86400000) });
  res.cookie('vibify_session', token, { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/', maxAge: config.sessionDays * 86400000 });
}
export async function register(req, res) {
  const data = z.object({ email: emailSchema, password: passwordSchema, username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._]+$/).transform(s => s.toLowerCase()), display_name: z.string().trim().min(1).max(100) }).strict().parse(req.body);
  if (await User.exists({ email: data.email }) || await Profile.exists({ username: data.username })) throw fail(409, 'Email or username already in use');
  const user = await User.create({ email: data.email, password_hash: await bcrypt.hash(data.password, 12) });
  try {
    const profile = await Profile.create({ user_id: user.id, username: data.username, display_name: data.display_name, search_tokens: searchTokens(`${data.username} ${data.display_name}`) });
    await publish('profiles', 'INSERT', serialize(profile));
  } catch (error) { await Profile.deleteOne({ user_id: user.id }); await User.deleteOne({ id: user.id }); throw error; }
  await createSession(user, req, res); res.status(201).json({ user: publicUser(user) });
}
async function claimLegacy(email, password) {
  const url = process.env.LEGACY_AUTH_URL, key = process.env.LEGACY_AUTH_PUBLIC_KEY;
  if (!url || !key) return null;
  // Temporary identity verification only. All application reads/writes remain in MongoDB.
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (!response?.ok) return null;
  const identity = (await response.json()).user;
  if (!identity?.email_confirmed_at || identity.email?.toLowerCase() !== email) return null;
  const user = await User.findOne({ id: identity.id, needs_claim: true });
  if (!user) return null;
  user.email = email; user.password_hash = await bcrypt.hash(password, 12); user.needs_claim = false;
  await user.save(); return user;
}
export async function login(req, res) {
  const { email, password } = z.object({ email: emailSchema, password: z.string().min(1).max(72) }).strict().parse(req.body);
  let user = await User.findOne({ email }).select('+password_hash');
  const valid = await bcrypt.compare(password, user?.password_hash || dummyHash);
  if (!valid || user?.needs_claim) user = await claimLegacy(email, password);
  if (!user) throw fail(401, 'Invalid email or password. Imported accounts may require account recovery.');
  await createSession(user, req, res); res.json({ user: publicUser(user) });
}
export async function logout(req, res) {
  if (req.cookies?.vibify_session) await Session.deleteOne({ token_hash: hash(req.cookies.vibify_session) });
  res.clearCookie('vibify_session', { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' }); res.json({ ok: true });
}
export async function requestReset(req, res) {
  const { email } = z.object({ email: emailSchema }).strict().parse(req.body);
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) throw fail(503, 'Email recovery is not configured. Contact the local administrator.');
  const user = await User.findOne({ email });
  if (user) {
    const token = randomBytes(32).toString('base64url');
    await Reset.deleteMany({ user_id: user.id });
    await Reset.create({ user_id: user.id, token_hash: hash(token), expires_at: new Date(Date.now() + 1800000) });
    await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.MAIL_FROM, to: email, subject: 'Reset your Vibify password', text: `Use this one-time link within 30 minutes: ${config.origin}/reset-password?token=${token}` });
  }
  res.json({ message: 'If the account is eligible, a recovery link has been sent.' });
}
export async function resetPassword(req, res) {
  const { token, password } = z.object({ token: z.string().min(40).max(100), password: passwordSchema }).strict().parse(req.body);
  const passwordHash = await bcrypt.hash(password, 12);
  const reset = await Reset.findOneAndDelete({ token_hash: hash(token), expires_at: { $gt: new Date() } });
  if (!reset) throw fail(400, 'Recovery link expired or already used');
  await User.updateOne({ id: reset.user_id }, { password_hash: passwordHash, needs_claim: false });
  await Session.deleteMany({ user_id: reset.user_id }); res.json({ message: 'Password updated. Please sign in.' });
}

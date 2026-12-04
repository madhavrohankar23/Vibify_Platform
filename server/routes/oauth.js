import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { OAuthState, User, Profile } from '../models/index.js';
import { hash, fail } from '../middleware/security.js';
import { createSession } from '../controllers/auth.js';
import { config } from '../config.js';
export const oauthRouter = Router();
oauthRouter.get('/google', async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) throw fail(503, 'Google sign-in requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server');
  const state = randomBytes(32).toString('base64url'), verifier = randomBytes(32).toString('base64url');
  await OAuthState.create({ token_hash: hash(state), verifier, expires_at: new Date(Date.now() + 600000) });
  res.cookie('vibify_oauth', state, { httpOnly: true, secure: config.production, sameSite: 'lax', maxAge: 600000, path: '/api/auth' });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: `${config.origin}/api/auth/google/callback`, response_type: 'code', scope: 'openid email profile', state, code_challenge: Buffer.from(hash(verifier), 'hex').toString('base64url'), code_challenge_method: 'S256' });
  res.json({ url: url.toString() });
});
oauthRouter.get('/google/callback', async (req, res) => {
  if (typeof req.query.state !== 'string' || req.query.state !== req.cookies.vibify_oauth || typeof req.query.code !== 'string') throw fail(400, 'Invalid Google sign-in state');
  const state = await OAuthState.findOneAndDelete({ token_hash: hash(req.query.state), expires_at: { $gt: new Date() } });
  if (!state) throw fail(400, 'Google sign-in expired');
  res.clearCookie('vibify_oauth', { path: '/api/auth' });
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, code: req.query.code, grant_type: 'authorization_code', redirect_uri: `${config.origin}/api/auth/google/callback`, code_verifier: state.verifier }), signal: AbortSignal.timeout(15000) });
  if (!tokenResponse.ok) throw fail(401, 'Google sign-in failed');
  const tokens = await tokenResponse.json();
  const identityResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(15000) });
  const identity = await identityResponse.json();
  if (!identityResponse.ok || !identity.email_verified || !identity.sub) throw fail(401, 'Google email must be verified');
  let user = await User.findOne({ $or: [{ google_sub: identity.sub }, { email: identity.email.toLowerCase() }] });
  if (!user) {
    user = await User.create({ email: identity.email, google_sub: identity.sub });
    try { await Profile.create({ user_id: user.id, username: `viber_${user.id.slice(0, 12).replace(/-/g, '')}`, display_name: (identity.name || '').slice(0, 100) }); }
    catch (error) { await User.deleteOne({ id: user.id }); throw error; }
  } else { user.google_sub = identity.sub; user.needs_claim = false; await user.save(); }
  await createSession(user, req, res); res.redirect(`${config.origin}/welcome`);
});

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import { config } from './config.js';
import { mongoose } from './db.js';
import { authenticate, protectWrites, errorHandler, fail } from './middleware/security.js';
import { register, login, logout, publicUser, requestReset, resetPassword } from './controllers/auth.js';
import { resourceController } from './controllers/resources.js';
import { mediaRouter } from './routes/media.js';
import { realtimeRouter } from './routes/realtime.js';
import { oauthRouter } from './routes/oauth.js';
import { chatRouter } from './routes/chat.js';
import { socialRouter } from './routes/social.js';
export function createApp() {
  const app = express(); app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], imgSrc: ["'self'", 'data:', 'blob:', 'https:'], fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'], mediaSrc: ["'self'", 'blob:'], connectSrc: ["'self'"], upgradeInsecureRequests: config.production ? [] : null } }, crossOriginEmbedderPolicy: false }));
  app.use(cors({ origin: config.origin, credentials: true }));
  app.use(cookieParser()); app.use(express.json({ limit: '256kb' })); app.use('/api', protectWrites);
  app.get('/api/health', async (req, res) => {
    try { if (mongoose.connection.readyState !== 1) throw new Error(); await mongoose.connection.db.admin().ping(); res.json({ status: 'ok', database: mongoose.connection.name }); }
    catch { res.status(503).json({ status: 'unavailable', database: 'unavailable' }); }
  });
  app.use('/api', (req, res, next) => { if (mongoose.connection.readyState !== 1) return next(fail(503, 'Database temporarily unavailable')); next(); });
  app.use('/api', rateLimit({ windowMs: 60000, limit: 1200, standardHeaders: 'draft-8', legacyHeaders: false }));
  const authLimit = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true });
  app.post('/api/auth/register', authLimit, register); app.post('/api/auth/login', authLimit, login);
  app.post('/api/auth/logout', logout);
  app.post('/api/auth/forgot-password', authLimit, requestReset); app.post('/api/auth/reset-password', authLimit, resetPassword);
  app.get('/api/auth/session', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));
  app.use('/api/auth', oauthRouter);
  app.use('/api', authenticate);
  app.use('/api/media', mediaRouter); app.use('/api/realtime', realtimeRouter); app.use('/api/chat', chatRouter);
  app.use('/api/v2', socialRouter);
  app.route('/api/data/:resource').get(resourceController).post(resourceController).patch(resourceController).delete(resourceController);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found' }));
  if (config.production) { app.use(express.static(path.resolve('dist'))); app.get('/{*path}', (req, res) => res.sendFile(path.resolve('dist/index.html'))); }
  app.use(errorHandler); return app;
}

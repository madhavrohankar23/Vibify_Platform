import 'dotenv/config';
export const config = {
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vibify',
  port: Number(process.env.PORT || 3001),
  host: process.env.HOST || '127.0.0.1',
  origin: process.env.APP_ORIGIN || 'http://localhost:8080',
  production: process.env.NODE_ENV === 'production',
  sessionDays: 7,
};

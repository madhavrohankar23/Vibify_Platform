import mongoose from 'mongoose';
import { config } from './config.js';
mongoose.set('bufferCommands', false);
mongoose.set('strictQuery', 'throw');
export async function connectDatabase(uri = config.mongoUri) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await mongoose.connect(uri, { maxPoolSize: 20, minPoolSize: 1, serverSelectionTimeoutMS: 4000, connectTimeoutMS: 4000, heartbeatFrequencyMS: 2000, socketTimeoutMS: 30000 });
      await mongoose.connection.db.admin().ping();
      return mongoose.connection;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, attempt * 1000));
    }
  }
}
mongoose.connection.on('disconnected', () => console.warn('MongoDB disconnected; driver will reconnect.'));
mongoose.connection.on('error', error => console.error('MongoDB connection error:', error.name));
export { mongoose };

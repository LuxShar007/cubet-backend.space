import mongoose from 'mongoose';
import { connectDatabase } from '../lib/db.js';
import { User, RefreshSession, Conversation, Message, RateLimit, SecurityToken } from '../lib/models.js';

try {
  await connectDatabase();
  const models = [User, RefreshSession, Conversation, Message, RateLimit, SecurityToken];
  for (const model of models) {
    await model.createIndexes();
    console.log('[Cubet DB] Indexes ensured for', model.modelName);
  }
} catch (error) {
  console.error('[Cubet DB] Index creation failed:', error?.message || error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}

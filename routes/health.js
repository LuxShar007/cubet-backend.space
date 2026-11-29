import mongoose from 'mongoose';
import { prepareApiRequest, sendJson } from '../lib/http.js';

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['GET'])) return;
  try {
    await mongoose.connection.db.admin().ping();
    return sendJson(res, 200, {
      status: 'ok',
      service: 'cubet-api',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    return sendJson(res, 503, {
      status: 'unavailable',
      service: 'cubet-api',
      database: 'unavailable',
    });
  }
}

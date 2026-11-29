import { prepareApiRequest, sendJson, serverError, safeUser } from '../../lib/http.js';
import { authenticateRequest } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['GET'])) return;

  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    return sendJson(res, 200, { user: safeUser(user) });
  } catch (error) {
    return serverError(res, error, 'auth/me');
  }
}

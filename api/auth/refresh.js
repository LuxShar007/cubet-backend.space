import { prepareApiRequest, enforceRateLimit, requireTrustedOrigin, serverError } from '../../lib/http.js';
import { rotateSession } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;
  if (!requireTrustedOrigin(req, res)) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-refresh', 20)) return;
    await rotateSession(req, res);
  } catch (error) {
    return serverError(res, error, 'auth/refresh');
  }
}

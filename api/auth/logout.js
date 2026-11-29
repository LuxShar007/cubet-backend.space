import { prepareApiRequest, enforceRateLimit, requireTrustedOrigin, sendJson, serverError } from '../../lib/http.js';
import { revokeSession } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;
  if (!requireTrustedOrigin(req, res)) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-logout', 30)) return;
    await revokeSession(req, res);
    return sendJson(res, 200, { success: true });
  } catch (error) {
    return serverError(res, error, 'auth/logout');
  }
}

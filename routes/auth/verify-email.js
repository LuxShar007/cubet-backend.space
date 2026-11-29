import { z } from 'zod';
import { User } from '../../lib/models.js';
import { prepareApiRequest, enforceRateLimit, readJsonBody, sendJson, serverError, validationError } from '../../lib/http.js';
import { consumeSecurityToken, SECURITY_TOKEN_PURPOSE } from '../../lib/security-tokens.js';

const schema = z.object({
  token: z.string().min(32).max(128),
}).strict();

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-verify-email', 10)) return;
    const parsed = schema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const token = await consumeSecurityToken(parsed.data.token, SECURITY_TOKEN_PURPOSE.EMAIL_VERIFICATION);
    if (!token) {
      return sendJson(res, 400, { error: { code: 'INVALID_OR_EXPIRED_TOKEN', message: 'This verification link is invalid or has expired. Request a new one.' } });
    }

    const user = await User.findOneAndUpdate(
      { _id: token.userId, status: 'active', emailVerifiedAt: null },
      { $set: { emailVerifiedAt: new Date() } },
      { new: true },
    );

    if (!user) {
      return sendJson(res, 400, { error: { code: 'INVALID_OR_EXPIRED_TOKEN', message: 'This verification link is invalid or has expired. Request a new one.' } });
    }

    return sendJson(res, 200, { success: true, user: { id: user._id.toString(), emailVerified: true } });
  } catch (error) {
    return serverError(res, error, 'auth/verify-email');
  }
}

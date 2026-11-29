import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User, RefreshSession } from '../../../lib/models.js';
import { prepareApiRequest, enforceRateLimit, readJsonBody, sendJson, serverError, validationError } from '../../../lib/http.js';
import { consumeSecurityToken, SECURITY_TOKEN_PURPOSE } from '../../../lib/security-tokens.js';

const passwordSchema = z.string()
  .min(12)
  .max(72)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes.',
  });

const schema = z.object({
  token: z.string().min(32).max(128),
  password: passwordSchema,
}).strict();

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-password-reset', 10)) return;
    const parsed = schema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const token = await consumeSecurityToken(parsed.data.token, SECURITY_TOKEN_PURPOSE.PASSWORD_RESET);

    if (!token) {
      return sendJson(res, 400, { error: { code: 'INVALID_OR_EXPIRED_TOKEN', message: 'This password reset link is invalid or has expired. Request a new one.' } });
    }

    const user = await User.findOneAndUpdate(
      { _id: token.userId, status: 'active' },
      { $set: { passwordHash }, $inc: { authVersion: 1 } },
      { new: true },
    );

    if (!user) {
      return sendJson(res, 400, { error: { code: 'INVALID_OR_EXPIRED_TOKEN', message: 'This password reset link is invalid or has expired. Request a new one.' } });
    }

    await RefreshSession.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );

    return sendJson(res, 200, { success: true, message: 'Your password has been reset. Please sign in again.' });
  } catch (error) {
    return serverError(res, error, 'auth/password/reset');
  }
}

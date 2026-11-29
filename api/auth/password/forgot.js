import { z } from 'zod';
import { User } from '../../../lib/models.js';
import { prepareApiRequest, enforceRateLimit, readJsonBody, sendJson, serverError, validationError } from '../../../lib/http.js';
import { createSecurityToken, SECURITY_TOKEN_PURPOSE } from '../../../lib/security-tokens.js';
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from '../../../lib/email.js';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const schema = z.object({
  email: z.string().trim().email().max(254),
}).strict();

const GENERIC_RESPONSE = {
  success: true,
  message: 'If an active account uses that email, a password reset link will be sent.',
};

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    if (!isEmailDeliveryConfigured()) {
      return sendJson(res, 503, { error: { code: 'EMAIL_DELIVERY_NOT_CONFIGURED', message: 'Password recovery email is not configured yet.' } });
    }
    if (!await enforceRateLimit(req, res, 'auth-password-forgot', 5)) return;
    const parsed = schema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const user = await User.findOne({
      email: parsed.data.email.toLowerCase(),
      status: 'active',
    });

    if (user) {
      const token = await createSecurityToken(
        user._id,
        SECURITY_TOKEN_PURPOSE.PASSWORD_RESET,
        RESET_TOKEN_TTL_MS,
      );

      try {
        await sendPasswordResetEmail(user, token);
      } catch (error) {
        // Keep the response identical for existing and unknown email addresses.
        console.error('[Cubet API] Password-reset email delivery failed:', error?.message || 'unknown error');
      }
    }

    return sendJson(res, 200, GENERIC_RESPONSE);
  } catch (error) {
    return serverError(res, error, 'auth/password/forgot');
  }
}

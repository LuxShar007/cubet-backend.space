import { prepareApiRequest, enforceRateLimit, sendJson, serverError } from '../../../lib/http.js';
import { authenticateRequest } from '../../../lib/auth.js';
import { createSecurityToken, SECURITY_TOKEN_PURPOSE } from '../../../lib/security-tokens.js';
import { isEmailDeliveryConfigured, sendVerificationEmail } from '../../../lib/email.js';

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (!await enforceRateLimit(req, res, 'auth-verification-resend', 3)) return;

    if (!isEmailDeliveryConfigured()) {
      return sendJson(res, 503, { error: { code: 'EMAIL_DELIVERY_NOT_CONFIGURED', message: 'Account verification email is not configured yet.' } });
    }

    if (user.emailVerifiedAt) {
      return sendJson(res, 200, { success: true, emailVerified: true });
    }

    const token = await createSecurityToken(
      user._id,
      SECURITY_TOKEN_PURPOSE.EMAIL_VERIFICATION,
      VERIFICATION_TOKEN_TTL_MS,
    );

    try {
      await sendVerificationEmail(user, token);
    } catch (error) {
      console.error('[Cubet API] Verification email delivery failed:', error?.message || 'unknown error');
      return sendJson(res, 503, { error: { code: 'EMAIL_DELIVERY_UNAVAILABLE', message: 'We could not send the verification email right now. Please try again later.' } });
    }

    return sendJson(res, 200, { success: true, emailVerified: false, emailSent: true });
  } catch (error) {
    return serverError(res, error, 'auth/verification/resend');
  }
}

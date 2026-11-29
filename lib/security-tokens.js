import { createHash, randomBytes } from 'node:crypto';
import { SecurityToken } from './models.js';

export const SECURITY_TOKEN_PURPOSE = Object.freeze({
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
});

const VALID_PURPOSES = new Set(Object.values(SECURITY_TOKEN_PURPOSE));

export function createOpaqueToken() {
  return randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export async function createSecurityToken(userId, purpose, ttlMs) {
  if (!VALID_PURPOSES.has(purpose)) throw new Error('Unsupported security-token purpose');
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('Token expiry must be a positive duration');

  const now = new Date();
  await SecurityToken.updateMany(
    { userId, purpose, consumedAt: null },
    { $set: { consumedAt: now } },
  );

  const rawToken = createOpaqueToken();
  await SecurityToken.create({
    userId,
    purpose,
    tokenHash: hashOpaqueToken(rawToken),
    expiresAt: new Date(now.getTime() + ttlMs),
  });

  return rawToken;
}

export async function consumeSecurityToken(rawToken, purpose) {
  if (!VALID_PURPOSES.has(purpose)) throw new Error('Unsupported security-token purpose');
  if (typeof rawToken !== 'string' || rawToken.length < 32 || rawToken.length > 128) return null;

  return SecurityToken.findOneAndUpdate(
    {
      tokenHash: hashOpaqueToken(rawToken),
      purpose,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { consumedAt: new Date() } },
    { new: true },
  ).select('userId purpose');
}

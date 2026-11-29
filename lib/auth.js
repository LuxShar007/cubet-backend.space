import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { RefreshSession, User } from './models.js';
import { getRefreshToken, safeUser, sendJson, setRefreshCookie, clearRefreshCookie } from './http.js';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

function accessSecret() {
  const value = process.env.AUTH_ACCESS_TOKEN_SECRET;
  if (!value || Buffer.byteLength(value, 'utf8') < 32) {
    throw new Error('AUTH_ACCESS_TOKEN_SECRET must contain at least 32 bytes');
  }
  return new TextEncoder().encode(value);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function refreshDays() {
  const value = Number(process.env.AUTH_REFRESH_TOKEN_DAYS || 30);
  return Number.isInteger(value) && value >= 1 && value <= 90 ? value : 30;
}

async function signAccessToken(userId, authVersion = 0) {
  return new SignJWT({ token_use: 'access', authVersion })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('cubet-api')
    .setAudience('cubet-clients')
    .setSubject(userId.toString())
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(String(ACCESS_TOKEN_TTL_SECONDS) + 's')
    .sign(accessSecret());
}

export async function authenticateRequest(req, res) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    sendJson(res, 401, { error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue.' } });
    return null;
  }

  if (!process.env.AUTH_ACCESS_TOKEN_SECRET || Buffer.byteLength(process.env.AUTH_ACCESS_TOKEN_SECRET, 'utf8') < 32) {
    sendJson(res, 503, { error: { code: 'AUTH_NOT_CONFIGURED', message: 'Authentication is not configured yet.' } });
    return null;
  }

  try {
    const { payload } = await jwtVerify(match[1], accessSecret(), {
      algorithms: ['HS256'],
      issuer: 'cubet-api',
      audience: 'cubet-clients',
    });
    if (payload.token_use !== 'access' || !payload.sub) throw new Error('Invalid access token');
    const authVersion = Number.isInteger(payload.authVersion) ? payload.authVersion : 0;
    const userFilter = { _id: payload.sub, status: 'active' };
    if (authVersion === 0) {
      // Keep pre-migration users (without the field) signed in until a password reset.
      userFilter.$or = [{ authVersion: 0 }, { authVersion: { $exists: false } }];
    } else {
      userFilter.authVersion = authVersion;
    }
    const user = await User.findOne(userFilter);
    if (!user) throw new Error('Inactive user');
    return user;
  } catch {
    sendJson(res, 401, { error: { code: 'INVALID_SESSION', message: 'Your session has expired. Please sign in again.' } });
    return null;
  }
}

export function requireVerifiedEmail(user, res) {
  if (user.emailVerifiedAt) return true;
  sendJson(res, 403, {
    error: {
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Please verify your email address before using Cubet messaging.',
    },
  });
  return false;
}

export async function issueSession(user, req, res) {
  const accessToken = await signAccessToken(user._id, Number(user.authVersion || 0));
  const refreshToken = randomBytes(48).toString('base64url');
  const days = refreshDays();
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  await RefreshSession.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    authVersion: Number(user.authVersion || 0),
    expiresAt,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 512) || null,
  });

  setRefreshCookie(res, refreshToken, days * 24 * 60 * 60);
  const response = {
    accessToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: safeUser(user),
  };

  if (String(req.headers['x-cubet-client'] || '').toLowerCase() === 'native') {
    response.refreshToken = refreshToken;
  }
  return response;
}

export async function rotateSession(req, res) {
  const rawToken = getRefreshToken(req);
  if (!rawToken || rawToken.length < 32 || rawToken.length > 256) {
    clearRefreshCookie(res);
    sendJson(res, 401, { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Please sign in again.' } });
    return;
  }

  const session = await RefreshSession.findOne({
    tokenHash: hashToken(rawToken),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!session) {
    clearRefreshCookie(res);
    sendJson(res, 401, { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Please sign in again.' } });
    return;
  }

  const revoked = await RefreshSession.findOneAndUpdate(
    { _id: session._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true },
  );
  if (!revoked) {
    clearRefreshCookie(res);
    sendJson(res, 401, { error: { code: 'REFRESH_TOKEN_REUSED', message: 'Your session was rotated. Please sign in again.' } });
    return;
  }

  const user = await User.findOne({ _id: session.userId, status: 'active' });
  if (!user || Number(session.authVersion || 0) !== Number(user.authVersion || 0)) {
    clearRefreshCookie(res);
    sendJson(res, 401, { error: { code: 'INVALID_SESSION', message: 'Please sign in again.' } });
    return;
  }

  sendJson(res, 200, await issueSession(user, req, res));
}

export async function revokeSession(req, res) {
  const rawToken = getRefreshToken(req);
  if (rawToken && rawToken.length >= 32 && rawToken.length <= 256) {
    await RefreshSession.updateOne(
      { tokenHash: hashToken(rawToken), revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
  clearRefreshCookie(res);
}

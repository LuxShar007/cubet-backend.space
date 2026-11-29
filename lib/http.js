import { connectDatabase } from './db.js';
import { RateLimit } from './models.js';

const DEFAULT_ORIGINS = [
  'https://cubet.space',
  'https://www.cubet.space',
  'https://cubet.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'tauri://localhost',
  'http://tauri.localhost',
];

function allowedOrigins() {
  const configured = process.env.CUBET_ALLOWED_ORIGINS;
  return new Set((configured ? configured.split(',') : DEFAULT_ORIGINS).map((item) => item.trim()).filter(Boolean));
}

export function requireTrustedOrigin(req, res) {
  const clientType = String(req.headers['x-cubet-client'] || '').toLowerCase();
  const origin = req.headers.origin;

  if (clientType === 'native') {
    if (origin && !allowedOrigins().has(origin)) {
      sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This application origin is not allowed.' } });
      return false;
    }

    const refreshToken = req.body?.refreshToken;
    if (typeof refreshToken !== 'string' || refreshToken.length < 32 || refreshToken.length > 256) {
      sendJson(res, 401, { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Please sign in again.' } });
      return false;
    }
    return true;
  }

  if (!origin || !allowedOrigins().has(origin)) {
    sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'A trusted application origin is required for this session action.' } });
    return false;
  }

  return true;
}

export function sendJson(res, status, payload) {
  res.status(status).json(payload);
}

export function prepareRequest(req, res, methods = ['GET', 'POST']) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');

  const origin = req.headers.origin;
  if (origin) {
    if (!allowedOrigins().has(origin)) {
      sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This application origin is not allowed.' } });
      return false;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  res.setHeader('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '));
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Cubet-Client');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return false;
  }

  if (!methods.includes(req.method)) {
    res.setHeader('Allow', [...methods, 'OPTIONS'].join(', '));
    sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } });
    return false;
  }

  return true;
}

export async function prepareApiRequest(req, res, methods = ['GET', 'POST']) {
  if (!prepareRequest(req, res, methods)) return false;
  try {
    await connectDatabase();
    return true;
  } catch (error) {
    console.error('[Cubet API] Database unavailable:', error?.message || 'unknown');
    sendJson(res, 503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' } });
    return false;
  }
}

export function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    try {
      if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 16 * 1024) return null;
    } catch {
      return null;
    }
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > 16 * 1024) return null;
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

export function validationError(res, issues) {
  sendJson(res, 400, {
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Please check the submitted details.',
      fields: issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    },
  });
}

export function serverError(res, error, context) {
  console.error('[Cubet API]', context, error?.message || 'unknown error');
  if (error?.code === 11000) {
    sendJson(res, 409, { error: { code: 'ALREADY_EXISTS', message: 'An account or resource with those details already exists.' } });
    return;
  }
  sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } });
}

export function getRefreshToken(req) {
  const isNative = String(req.headers['x-cubet-client'] || '').toLowerCase() === 'native';
  const nativeToken = req.body?.refreshToken;
  if (isNative && typeof nativeToken === 'string') return nativeToken;

  const fromCookies = req.cookies?.cubet_refresh;
  if (typeof fromCookies === 'string') return fromCookies;

  const cookieHeader = req.headers.cookie || '';
  const entry = cookieHeader.split(';').map((item) => item.trim()).find((item) => item.startsWith('cubet_refresh='));
  if (!entry) return null;
  try {
    return decodeURIComponent(entry.slice('cubet_refresh='.length));
  } catch {
    return null;
  }
}

export function setRefreshCookie(res, token, maxAgeSeconds) {
  const parts = [
    'cubet_refresh=' + encodeURIComponent(token),
    'HttpOnly',
    'Path=/api/auth',
    'SameSite=' + (process.env.AUTH_COOKIE_SAME_SITE || 'Lax'),
    'Max-Age=' + String(maxAgeSeconds),
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  if (process.env.AUTH_COOKIE_DOMAIN) parts.push('Domain=' + process.env.AUTH_COOKIE_DOMAIN);
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearRefreshCookie(res) {
  const parts = [
    'cubet_refresh=',
    'HttpOnly',
    'Path=/api/auth',
    'SameSite=' + (process.env.AUTH_COOKIE_SAME_SITE || 'Lax'),
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  if (process.env.AUTH_COOKIE_DOMAIN) parts.push('Domain=' + process.env.AUTH_COOKIE_DOMAIN);
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requestIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return String(req.headers['x-real-ip'] || 'unknown').slice(0, 64);
}

export async function enforceRateLimit(req, res, scope, limit, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const key = [scope, requestIp(req), bucket].join(':');
  const expiresAt = new Date((bucket + 1) * windowMs + 60_000);
  let entry;

  try {
    entry = await RateLimit.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, new: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    entry = await RateLimit.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { new: true });
  }

  if (!entry || entry.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' } });
    return false;
  }

  return true;
}

export function safeUser(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    displayName: user.displayName,
    handle: user.handle,
    avatarUrl: user.avatarUrl || null,
    emailVerified: Boolean(user.emailVerifiedAt),
    createdAt: user.createdAt,
  };
}

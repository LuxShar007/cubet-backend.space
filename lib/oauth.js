import { randomBytes, timingSafeEqual } from 'node:crypto';

const STATE_COOKIE_PREFIX = 'cubet_oauth_';
const STATE_TTL_SECONDS = 10 * 60;
const SUPPORTED_PROVIDERS = new Set(['spotify', 'youtube']);
const DEFAULT_REDIRECT_BASE_URL = 'https://cubet-backend-space.vercel.app';

function stateCookieName(provider) {
  if (!SUPPORTED_PROVIDERS.has(provider)) {
    throw new Error('Unsupported OAuth provider');
  }
  return STATE_COOKIE_PREFIX + provider + '_state';
}

export function getOAuthRedirectUri(provider) {
  stateCookieName(provider);
  const configuredBaseUrl = process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL || DEFAULT_REDIRECT_BASE_URL;
  const baseUrl = new URL(configuredBaseUrl);

  if (
    baseUrl.pathname !== '/' ||
    baseUrl.search ||
    baseUrl.hash ||
    baseUrl.username ||
    baseUrl.password ||
    (process.env.NODE_ENV === 'production' && baseUrl.protocol !== 'https:')
  ) {
    throw new Error('PROVIDER_OAUTH_REDIRECT_BASE_URL must be an HTTPS origin without a path');
  }

  return baseUrl.origin + '/api/callback/' + provider;
}

function readCookie(req, name) {
  const header = req.headers?.cookie;
  if (typeof header !== 'string') return null;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;

    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }

  return null;
}

export function createOAuthState(provider, res) {
  const name = stateCookieName(provider);
  const state = randomBytes(32).toString('base64url');
  const parts = [
    name + '=' + encodeURIComponent(state),
    'HttpOnly',
    'Path=/api/callback',
    'SameSite=Lax',
    'Max-Age=' + String(STATE_TTL_SECONDS),
  ];

  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
  return state;
}

export function clearOAuthState(provider, res) {
  const parts = [
    stateCookieName(provider) + '=',
    'HttpOnly',
    'Path=/api/callback',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];

  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function consumeOAuthState(req, res, provider) {
  const storedState = readCookie(req, stateCookieName(provider));
  const returnedState = typeof req.query?.state === 'string' ? req.query.state : '';

  // Clear before checking so a state value cannot be replayed after the callback.
  clearOAuthState(provider, res);

  if (!storedState || !returnedState) return false;

  const stored = Buffer.from(storedState, 'utf8');
  const returned = Buffer.from(returnedState, 'utf8');
  return stored.length === returned.length && timingSafeEqual(stored, returned);
}

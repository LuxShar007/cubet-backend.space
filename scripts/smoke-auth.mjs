#!/usr/bin/env node

/**
 * Non-destructive native-session staging smoke test.
 *
 * Required environment:
 *   CUBET_API_BASE_URL=https://<staging-api-origin>
 *   CUBET_SMOKE_EMAIL=<dedicated, already-verified staging account>
 *   CUBET_SMOKE_PASSWORD=<password for that account>
 *   CUBET_SMOKE_ALLOW_SESSION_ROTATION=true
 *
 * This creates and then revokes one refresh session. It does not create users,
 * send email, or print credentials/tokens.
 */

const baseUrl = process.env.CUBET_API_BASE_URL?.trim();
const email = process.env.CUBET_SMOKE_EMAIL?.trim();
const password = process.env.CUBET_SMOKE_PASSWORD;
const allowRotation = process.env.CUBET_SMOKE_ALLOW_SESSION_ROTATION === 'true';
const timeoutMs = 15_000;

function validateConfiguration() {
  if (!baseUrl || !email || !password) {
    throw new Error(
      'Set CUBET_API_BASE_URL, CUBET_SMOKE_EMAIL and CUBET_SMOKE_PASSWORD.',
    );
  }

  if (!allowRotation) {
    throw new Error(
      'Set CUBET_SMOKE_ALLOW_SESSION_ROTATION=true to confirm this test may create, rotate and revoke a test session.',
    );
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('CUBET_API_BASE_URL must be a valid absolute URL.');
  }

  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('CUBET_API_BASE_URL must use HTTPS (HTTP is only for localhost).');
  }

  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
    throw new Error('HTTP is permitted only for localhost smoke tests.');
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('CUBET_API_BASE_URL must be an origin without credentials, query or fragment.');
  }

  if (parsed.pathname !== '/') {
    throw new Error('CUBET_API_BASE_URL must be an origin only, without a path.');
  }

  return parsed;
}

async function request(base, path, { method = 'GET', body, accessToken } = {}) {
  const headers = {
    Accept: 'application/json',
    'X-Cubet-Client': 'native',
  };

  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;

  const response = await fetch(new URL(path, base), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(method + ' ' + path + ' returned non-JSON (HTTP ' + response.status + ').');
  }

  return { response, payload };
}

function requireStatus(result, expectedStatus, operation) {
  if (result.response.status !== expectedStatus) {
    const error = result.payload?.error;
    const code = typeof error?.code === 'string' ? ' (' + error.code + ')' : '';
    throw new Error(
      operation + ' expected HTTP ' + expectedStatus +
      ', received HTTP ' + result.response.status + code + '.',
    );
  }
  return result.payload;
}

function assertNativeSession(payload, label) {
  if (
    typeof payload?.accessToken !== 'string' ||
    payload.accessToken.length < 20 ||
    typeof payload?.refreshToken !== 'string' ||
    payload.refreshToken.length < 32 ||
    !Number.isInteger(payload?.expiresIn) ||
    !payload?.user ||
    typeof payload.user.email !== 'string'
  ) {
    throw new Error(label + ' returned an incomplete native session.');
  }
}

async function run() {
  const base = validateConfiguration();
  console.log('[Cubet auth smoke] Target: ' + base.origin);
  console.log('[Cubet auth smoke] Account: configured dedicated test account (credentials hidden)');

  const health = await request(base, '/api/health');
  const healthPayload = requireStatus(health, 200, 'Health check');
  if (healthPayload.status !== 'ok' || healthPayload.database !== 'connected') {
    throw new Error('Health check did not confirm API and database readiness.');
  }
  console.log('[Cubet auth smoke] PASS health + database ping');

  const login = await request(base, '/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  const loginPayload = requireStatus(login, 200, 'Native login');
  assertNativeSession(loginPayload, 'Native login');
  const initialRefreshToken = loginPayload.refreshToken;
  let activeRefreshToken = initialRefreshToken;
  console.log('[Cubet auth smoke] PASS native login + refresh token response');

  try {
    const me = await request(base, '/api/auth/me', {
      accessToken: loginPayload.accessToken,
    });
    const mePayload = requireStatus(me, 200, 'Authenticated profile');
    if (mePayload.user?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new Error('Authenticated profile did not match the configured smoke-test account.');
    }
    console.log('[Cubet auth smoke] PASS authenticated profile');

    const refresh = await request(base, '/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: activeRefreshToken },
    });
    const refreshPayload = requireStatus(refresh, 200, 'Native refresh');
    if (typeof refreshPayload.refreshToken === 'string') {
      activeRefreshToken = refreshPayload.refreshToken;
    }
    assertNativeSession(refreshPayload, 'Native refresh');
    if (refreshPayload.refreshToken === initialRefreshToken) {
      throw new Error('Refresh endpoint did not rotate the native refresh token.');
    }
    console.log('[Cubet auth smoke] PASS refresh token rotation');

    const refreshedMe = await request(base, '/api/auth/me', {
      accessToken: refreshPayload.accessToken,
    });
    const refreshedMePayload = requireStatus(refreshedMe, 200, 'Profile after refresh');
    if (refreshedMePayload.user?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new Error('Refreshed access token did not resolve the expected account.');
    }
    console.log('[Cubet auth smoke] PASS refreshed access token');

    const logout = await request(base, '/api/auth/logout', {
      method: 'POST',
      body: { refreshToken: activeRefreshToken },
    });
    const logoutPayload = requireStatus(logout, 200, 'Native logout');
    if (logoutPayload.success !== true) {
      throw new Error('Logout did not confirm success.');
    }
    activeRefreshToken = null;
    console.log('[Cubet auth smoke] PASS native logout');

    const revokedRefresh = await request(base, '/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: refreshPayload.refreshToken },
    });
    requireStatus(revokedRefresh, 401, 'Refresh after logout');
    console.log('[Cubet auth smoke] PASS revoked refresh token rejected');
  } finally {
    if (activeRefreshToken) {
      try {
        await request(base, '/api/auth/logout', {
          method: 'POST',
          body: { refreshToken: activeRefreshToken },
        });
      } catch {
        console.error('[Cubet auth smoke] WARNING: automatic session cleanup failed; revoke the dedicated staging account session manually.');
      }
    }
  }

  console.log('[Cubet auth smoke] ALL CHECKS PASSED');
}

run().catch((error) => {
  console.error('[Cubet auth smoke] FAIL: ' + (error instanceof Error ? error.message : 'Unexpected smoke-test failure.'));
  process.exitCode = 1;
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { requireTrustedOrigin } from '../lib/http.js';

process.env.CUBET_ALLOWED_ORIGINS = 'https://cubet.space,tauri://localhost';

function responseRecorder() {
  return {
    statusCode: null,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
}

test('allows browser session actions from an exact trusted origin', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin(
    { headers: { origin: 'https://cubet.space' }, body: {} },
    res,
  );

  assert.equal(allowed, true);
  assert.equal(res.statusCode, null);
});

test('rejects browser session actions when Origin is missing', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin({ headers: {}, body: {} }, res);

  assert.equal(allowed, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.error.code, 'ORIGIN_NOT_ALLOWED');
});

test('rejects browser session actions from an untrusted origin', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin(
    { headers: { origin: 'https://attacker.example' }, body: {} },
    res,
  );

  assert.equal(allowed, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.error.code, 'ORIGIN_NOT_ALLOWED');
});

test('allows native session actions with a supplied refresh token and no Origin', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin(
    {
      headers: { 'x-cubet-client': 'native' },
      body: { refreshToken: 'r'.repeat(48) },
    },
    res,
  );

  assert.equal(allowed, true);
  assert.equal(res.statusCode, null);
});

test('rejects native session actions with an untrusted supplied Origin', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin(
    {
      headers: { 'x-cubet-client': 'native', origin: 'https://attacker.example' },
      body: { refreshToken: 'r'.repeat(48) },
    },
    res,
  );

  assert.equal(allowed, false);
  assert.equal(res.statusCode, 403);
});

test('rejects native session actions without a body refresh token', () => {
  const res = responseRecorder();
  const allowed = requireTrustedOrigin(
    { headers: { 'x-cubet-client': 'native' }, body: {} },
    res,
  );

  assert.equal(allowed, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.payload.error.code, 'INVALID_REFRESH_TOKEN');
});

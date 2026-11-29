import test from 'node:test';
import assert from 'node:assert/strict';
import { isEmailDeliveryConfigured, sendVerificationEmail, sendPasswordResetEmail } from '../lib/email.js';

function withEnv(values, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }
  return Promise.resolve().then(fn).finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('reports email delivery as configured only when key and sender exist', async () => {
  await withEnv({ RESEND_API_KEY: null, EMAIL_FROM: null }, async () => {
    assert.equal(isEmailDeliveryConfigured(), false);
  });
  await withEnv({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Cubet <hello@example.com>',
    APP_BASE_URL: 'https://cubet.example',
  }, async () => {
    assert.equal(isEmailDeliveryConfigured(), true);
  });
});

test('requires an explicit frontend origin before account email delivery can be enabled', async () => {
  await withEnv({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Cubet <hello@example.com>',
    APP_BASE_URL: null,
    NODE_ENV: 'test',
  }, async () => {
    assert.equal(isEmailDeliveryConfigured(), false);
    await assert.rejects(
      () => sendVerificationEmail({ email: 'listener@example.com' }, 'a'.repeat(43)),
      /APP_BASE_URL is required/,
    );
  });
});

test('sends verification email through Resend using a URL-safe verification link', async () => {
  await withEnv({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Cubet <hello@example.com>',
    APP_BASE_URL: 'https://cubet.example',
    NODE_ENV: 'test',
  }, async () => {
    const previousFetch = globalThis.fetch;
    let request;
    globalThis.fetch = async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ id: 'email_test_id' }) };
    };

    try {
      await sendVerificationEmail({
        email: 'listener@example.com',
        displayName: '<Listener>',
      }, 'a'.repeat(43));

      assert.equal(request.url, 'https://api.resend.com/emails');
      assert.equal(request.options.headers.Authorization, 'Bearer re_test_key');
      assert.equal(request.body.to[0], 'listener@example.com');
      assert.match(request.body.html, /&lt;Listener&gt;/);
      assert.ok(request.body.text.includes('https://cubet.example/verify-email/#token='));
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});


test('sends password reset links with tokens in URL fragments', async () => {
  await withEnv({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Cubet <hello@example.com>',
    APP_BASE_URL: 'https://cubet.example',
    NODE_ENV: 'test',
  }, async () => {
    const previousFetch = globalThis.fetch;
    let request;
    globalThis.fetch = async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ id: 'email_reset_test_id' }) };
    };

    try {
      await sendPasswordResetEmail({
        email: 'listener@example.com',
        displayName: 'Listener',
      }, 'b'.repeat(43));

      assert.ok(request.body.text.includes('https://cubet.example/reset-password/#token='));
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test('rejects invalid production app base URLs', async () => {
  await withEnv({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Cubet <hello@example.com>',
    APP_BASE_URL: 'http://cubet.example',
    NODE_ENV: 'production',
  }, async () => {
    await assert.rejects(
      () => sendPasswordResetEmail({ email: 'listener@example.com' }, 'b'.repeat(43)),
      /APP_BASE_URL must be an HTTP\(S\) origin without a path/,
    );
  });
});

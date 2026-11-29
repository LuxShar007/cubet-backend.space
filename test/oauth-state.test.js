import test from 'node:test';
import assert from 'node:assert/strict';
import { createOAuthState, consumeOAuthState, getOAuthRedirectUri } from '../lib/oauth.js';

function responseRecorder() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
  };
}

function cookieValue(header) {
  return header.split(';', 1)[0].split('=').slice(1).join('=');
}

test('creates a fresh high-entropy OAuth state and an HttpOnly Lax cookie', () => {
  const res = responseRecorder();
  const state = createOAuthState('spotify', res);
  const cookie = res.headers['set-cookie'];

  assert.equal(state.length, 43);
  assert.match(cookie, /^cubet_oauth_spotify_state=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\/api\/callback/);
  assert.match(cookie, /Max-Age=600/);
});

test('accepts matching state and clears the cookie after callback', () => {
  const startResponse = responseRecorder();
  const state = createOAuthState('spotify', startResponse);
  const callbackResponse = responseRecorder();

  const valid = consumeOAuthState({
    headers: { cookie: 'cubet_oauth_spotify_state=' + cookieValue(startResponse.headers['set-cookie']) },
    query: { state },
  }, callbackResponse, 'spotify');

  assert.equal(valid, true);
  assert.match(callbackResponse.headers['set-cookie'], /Max-Age=0/);
});

test('rejects a mismatched state and clears the cookie', () => {
  const startResponse = responseRecorder();
  createOAuthState('spotify', startResponse);
  const callbackResponse = responseRecorder();

  const valid = consumeOAuthState({
    headers: { cookie: 'cubet_oauth_spotify_state=' + cookieValue(startResponse.headers['set-cookie']) },
    query: { state: 'attacker-controlled-state' },
  }, callbackResponse, 'spotify');

  assert.equal(valid, false);
  assert.match(callbackResponse.headers['set-cookie'], /Max-Age=0/);
});

test('rejects a callback with no state cookie', () => {
  const res = responseRecorder();
  assert.equal(consumeOAuthState({ headers: {}, query: { state: 'abc' } }, res, 'youtube'), false);
});

test('keeps provider state cookies separate', () => {
  const res = responseRecorder();
  const spotifyState = createOAuthState('spotify', res);
  const youtubeState = createOAuthState('youtube', res);

  assert.notEqual(spotifyState, youtubeState);
  assert.match(res.headers['set-cookie'], /^cubet_oauth_youtube_state=/);
});

test('uses a configurable HTTPS callback origin and normalizes a trailing slash', () => {
  const original = process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL;
  process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL = 'https://api.cubet.space/';

  try {
    assert.equal(getOAuthRedirectUri('spotify'), 'https://api.cubet.space/api/callback/spotify');
    assert.equal(getOAuthRedirectUri('youtube'), 'https://api.cubet.space/api/callback/youtube');
  } finally {
    if (original === undefined) delete process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL;
    else process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL = original;
  }
});

test('rejects invalid callback base URLs', () => {
  const original = process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL;
  process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL = 'https://api.cubet.space/oauth/callback';

  try {
    assert.throws(() => getOAuthRedirectUri('spotify'), /must be an HTTPS origin/);
  } finally {
    if (original === undefined) delete process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL;
    else process.env.PROVIDER_OAUTH_REDIRECT_BASE_URL = original;
  }
});

test('rejects unsupported OAuth providers', () => {
  assert.throws(() => createOAuthState('unknown', responseRecorder()), /Unsupported OAuth provider/);
});

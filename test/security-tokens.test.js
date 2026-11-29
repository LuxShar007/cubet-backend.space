import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpaqueToken, hashOpaqueToken } from '../lib/security-tokens.js';

test('creates URL-safe opaque tokens with 256 bits of entropy', () => {
  const first = createOpaqueToken();
  const second = createOpaqueToken();

  assert.equal(first.length, 43);
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(first, second);
});

test('hashes opaque tokens consistently without returning the raw token', () => {
  const token = createOpaqueToken();
  const digest = hashOpaqueToken(token);

  assert.equal(digest.length, 64);
  assert.match(digest, /^[a-f0-9]+$/);
  assert.equal(digest, hashOpaqueToken(token));
  assert.notEqual(digest, token);
});

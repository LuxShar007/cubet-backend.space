import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiRoute } from '../lib/api-route-dispatch.js';

const health = () => {};
const messages = () => {};
const routes = { health };

test('resolves a static API route', () => {
  assert.deepEqual(resolveApiRoute('health', routes), {
    handler: health,
    params: {},
  });
});

test('resolves a route path captured as an array of segments', () => {
  assert.deepEqual(resolveApiRoute(['health'], routes), {
    handler: health,
    params: {},
  });
});

test('resolves conversation message routes and extracts the conversation id', () => {
  assert.deepEqual(
    resolveApiRoute('conversations/507f1f77bcf86cd799439011/messages', routes, {
      conversationMessages: messages,
    }),
    {
      handler: messages,
      params: { id: '507f1f77bcf86cd799439011' },
    },
  );
});

test('returns null for an unknown route', () => {
  assert.equal(resolveApiRoute('not-a-route', routes), null);
});

test('does not resolve an empty or null-byte route', () => {
  assert.equal(resolveApiRoute('', routes), null);
  assert.equal(resolveApiRoute('health\0extra', routes), null);
});

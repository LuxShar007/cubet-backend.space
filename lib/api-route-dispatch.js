/**
 * Resolve an incoming path to a Cubet API handler.
 * Kept separate from Vercel request objects so routing stays unit-testable.
 */
export function resolveApiRoute(pathValue, routes, dynamicHandlers = {}) {
  const values = Array.isArray(pathValue) ? pathValue : [pathValue];
  const rawPath = values
    .filter((value) => typeof value === 'string')
    .flatMap((value) => value.split('/'))
    .filter(Boolean)
    .join('/');

  const normalizedPath = rawPath.replace(/^\/+|\/+$/g, '');
  if (!normalizedPath || normalizedPath.includes('\0')) return null;

  const messageMatch = /^conversations\/([^/]+)\/messages$/.exec(normalizedPath);
  if (messageMatch) {
    const handler = dynamicHandlers.conversationMessages;
    return typeof handler === 'function'
      ? { handler, params: { id: messageMatch[1] } }
      : null;
  }

  if (!Object.hasOwn(routes, normalizedPath)) return null;
  const handler = routes[normalizedPath];
  return typeof handler === 'function' ? { handler, params: {} } : null;
}

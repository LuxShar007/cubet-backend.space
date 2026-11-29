import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../../lib/models.js';
import { prepareApiRequest, enforceRateLimit, readJsonBody, validationError, sendJson, serverError } from '../../lib/http.js';
import { issueSession } from '../../lib/auth.js';

const passwordSchema = z.string()
  .min(12)
  .max(72)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes.',
  });

const schema = z.object({
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  displayName: z.string().trim().min(2).max(40),
  handle: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/).optional(),
}).strict();

function createHandle(displayName) {
  const base = displayName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'listener';
  return base + '_' + Math.random().toString(36).slice(2, 6);
}

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-register', 5)) return;
    const parsed = schema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const email = parsed.data.email.toLowerCase();
    if (await User.exists({ email })) {
      return sendJson(res, 409, { error: { code: 'ACCOUNT_EXISTS', message: 'An account with this email already exists.' } });
    }

    let handle = (parsed.data.handle || createHandle(parsed.data.displayName)).toLowerCase();
    if (await User.exists({ handle })) {
      if (parsed.data.handle) {
        return sendJson(res, 409, { error: { code: 'HANDLE_TAKEN', message: 'That username is already in use.' } });
      }
      handle = createHandle(parsed.data.displayName);
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const user = await User.create({
      email,
      passwordHash,
      displayName: parsed.data.displayName,
      handle,
    });

    return sendJson(res, 201, await issueSession(user, req, res));
  } catch (error) {
    return serverError(res, error, 'auth/register');
  }
}

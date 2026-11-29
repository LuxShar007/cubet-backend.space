import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../../lib/models.js';
import { prepareApiRequest, enforceRateLimit, readJsonBody, validationError, sendJson, serverError } from '../../lib/http.js';
import { issueSession } from '../../lib/auth.js';

const passwordSchema = z.string()
  .min(1)
  .max(72)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes.',
  });

const schema = z.object({
  email: z.string().trim().email().max(254),
  password: passwordSchema,
}).strict();

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['POST'])) return;

  try {
    if (!await enforceRateLimit(req, res, 'auth-login', 10)) return;
    const parsed = schema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const user = await User.findOne({
      email: parsed.data.email.toLowerCase(),
      status: 'active',
    }).select('+passwordHash');

    const valid = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;
    if (!valid) {
      return sendJson(res, 401, { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } });
    }

    return sendJson(res, 200, await issueSession(user, req, res));
  } catch (error) {
    return serverError(res, error, 'auth/login');
  }
}

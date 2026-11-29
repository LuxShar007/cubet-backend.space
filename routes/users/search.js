import { User } from '../../lib/models.js';
import {
  prepareApiRequest,
  enforceRateLimit,
  sendJson,
  serverError,
} from '../../lib/http.js';
import { authenticateRequest, requireVerifiedEmail } from '../../lib/auth.js';

function escapeRegex(value) {
  const special = ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\'];
  return [...value].map((char) => special.includes(char) ? '\\' + char : char).join('');
}

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['GET'])) return;

  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (!requireVerifiedEmail(user, res)) return;
    if (!await enforceRateLimit(req, res, 'user-search', 60)) return;

    const query = String(req.query.q || '').trim();
    if (query.length < 2 || query.length > 40) {
      return sendJson(res, 400, { error: { code: 'INVALID_QUERY', message: 'Search must contain between 2 and 40 characters.' } });
    }

    const pattern = new RegExp(escapeRegex(query), 'i');
    const users = await User.find({
      _id: { $ne: user._id },
      status: 'active',
      $or: [{ handle: pattern }, { displayName: pattern }],
    })
      .select('displayName handle avatarUrl')
      .sort({ displayName: 1 })
      .limit(20)
      .lean();

    return sendJson(res, 200, {
      users: users.map((item) => ({
        id: item._id.toString(),
        displayName: item.displayName,
        handle: item.handle,
        avatarUrl: item.avatarUrl || null,
      })),
    });
  } catch (error) {
    return serverError(res, error, 'users/search');
  }
}

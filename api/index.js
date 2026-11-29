import { resolveApiRoute } from '../lib/api-route-dispatch.js';

import login from '../routes/auth/login.js';
import logout from '../routes/auth/logout.js';
import me from '../routes/auth/me.js';
import forgotPassword from '../routes/auth/password/forgot.js';
import resetPassword from '../routes/auth/password/reset.js';
import refresh from '../routes/auth/refresh.js';
import register from '../routes/auth/register.js';
import resendVerification from '../routes/auth/verification/resend.js';
import verifyEmail from '../routes/auth/verify-email.js';
import spotifyCallback from '../routes/callback/spotify.js';
import youtubeCallback from '../routes/callback/youtube.js';
import conversationMessages from '../routes/conversations/[id]/messages.js';
import conversations from '../routes/conversations/index.js';
import health from '../routes/health.js';
import spotifyLogin from '../routes/login/spotify.js';
import youtubeLogin from '../routes/login/youtube.js';
import userSearch from '../routes/users/search.js';

const routes = Object.freeze({
  'auth/login': login,
  'auth/logout': logout,
  'auth/me': me,
  'auth/password/forgot': forgotPassword,
  'auth/password/reset': resetPassword,
  'auth/refresh': refresh,
  'auth/register': register,
  'auth/verification/resend': resendVerification,
  'auth/verify-email': verifyEmail,
  'callback/spotify': spotifyCallback,
  'callback/youtube': youtubeCallback,
  conversations,
  health,
  'login/spotify': spotifyLogin,
  'login/youtube': youtubeLogin,
  'users/search': userSearch,
});

export default async function handler(req, res) {
  const route = resolveApiRoute(
    req.query?.__cubet_route,
    routes,
    { conversationMessages },
  );

  if (!route) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found.',
      },
    });
  }

  if (route.params?.id !== undefined) {
    req.query = { ...(req.query || {}), id: route.params.id };
  }

  return route.handler(req, res);
}

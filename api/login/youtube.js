import { createOAuthState } from '../../lib/oauth.js';

// Starts the Google/YouTube authorization-code flow.
export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed.');
  }

  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).send('YouTube sign-in is not configured.');
  }

  const scope = 'https://www.googleapis.com/auth/youtube.readonly';
  const redirectUri = 'https://cubet-backend-space.vercel.app/api/callback/youtube';
  const state = createOAuthState('youtube', res);

  const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    scope,
    access_type: 'offline',
    include_granted_scopes: 'true',
    response_type: 'code',
    redirect_uri: redirectUri,
    client_id: process.env.GOOGLE_CLIENT_ID,
    state,
  }).toString();

  return res.redirect(307, authUrl);
}

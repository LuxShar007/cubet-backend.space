import { createOAuthState } from '../../lib/oauth.js';

// Starts the Spotify authorization-code flow.
export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed.');
  }

  if (!process.env.SPOTIFY_CLIENT_ID) {
    return res.status(503).send('Spotify sign-in is not configured.');
  }

  const scope = 'user-read-private user-read-email';
  const redirectUri = 'https://cubet-backend-space.vercel.app/api/callback/spotify';
  const state = createOAuthState('spotify', res);

  const authUrl = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    response_type: 'code',
    client_id: process.env.SPOTIFY_CLIENT_ID,
    scope,
    redirect_uri: redirectUri,
    state,
  }).toString();

  return res.redirect(307, authUrl);
}

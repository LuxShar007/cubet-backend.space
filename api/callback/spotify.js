import axios from 'axios';
import { consumeOAuthState } from '../../lib/oauth.js';

// Handles the redirect back from Spotify.
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed.');
  }

  if (!consumeOAuthState(req, res, 'spotify')) {
    return res.status(400).send('Spotify sign-in could not be verified. Please try again.');
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code) return res.status(400).send('Spotify did not return an authorization code.');

  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) {
    return res.status(503).send('Spotify sign-in is not configured.');
  }

  const frontendUrl = 'https://cubet.space';
  const redirectUri = 'https://cubet-backend-space.vercel.app/api/callback/spotify';

  try {
    const response = await axios({
      method: 'post',
      url: 'https://accounts.spotify.com/api/token',
      data: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
      headers: {
        Authorization: 'Basic ' + Buffer.from(
          process.env.SPOTIFY_CLIENT_ID + ':' + process.env.SPOTIFY_CLIENT_SECRET,
        ).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    const accessToken = response.data.access_token;
    if (typeof accessToken !== 'string' || !accessToken) {
      return res.status(502).send('Spotify did not return an access token.');
    }

    return res.redirect(307, frontendUrl + '/recommendations.html#access_token=' + encodeURIComponent(accessToken));
  } catch (error) {
    console.error('Spotify Callback Error:', error.response?.status || 'request failed');
    return res.status(502).send('Error during Spotify authentication.');
  }
}

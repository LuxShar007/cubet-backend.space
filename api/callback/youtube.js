import axios from 'axios';
import { consumeOAuthState } from '../../lib/oauth.js';

// Handles the redirect back from Google.
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed.');
  }

  if (!consumeOAuthState(req, res, 'youtube')) {
    return res.status(400).send('YouTube sign-in could not be verified. Please try again.');
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code) return res.status(400).send('Google did not return an authorization code.');

  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(503).send('YouTube sign-in is not configured.');
  }

  const frontendUrl = 'https://cubet.space';
  const redirectUri = 'https://cubet-backend-space.vercel.app/api/callback/youtube';

  try {
    const response = await axios({
      method: 'post',
      url: 'https://oauth2.googleapis.com/token',
      data: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const accessToken = response.data.access_token;
    if (typeof accessToken !== 'string' || !accessToken) {
      return res.status(502).send('Google did not return an access token.');
    }

    return res.redirect(307, frontendUrl + '/recommendations.html#access_token=' + encodeURIComponent(accessToken) + '&source=youtube');
  } catch (error) {
    console.error('YouTube Callback Error:', error.response?.status || 'request failed');
    return res.status(502).send('Error during YouTube authentication.');
  }
}

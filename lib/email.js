const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function emailConfig() {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

function appBaseUrl() {
  const configured = process.env.APP_BASE_URL;
  if (!configured) {
    throw new Error('APP_BASE_URL is required to generate account emails');
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('APP_BASE_URL must be a valid HTTP(S) origin');
  }

  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    url.origin === 'null' ||
    (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')
  ) {
    throw new Error('APP_BASE_URL must be an HTTP(S) origin without a path and use HTTPS in production');
  }
  return url.origin;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function sendEmail({ to, subject, html, text }) {
  const config = emailConfig();
  if (!config) throw new Error('Email delivery is not configured');

  let response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'Cubet-API/1.0',
      },
      body: JSON.stringify({
        from: config.from,
        to: [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('Email provider request failed');
  }

  if (!response.ok) {
    throw new Error('Email provider rejected the message (HTTP ' + response.status + ')');
  }

  return response.json();
}

export function isEmailDeliveryConfigured() {
  try {
    appBaseUrl();
    return Boolean(emailConfig());
  } catch {
    return false;
  }
}

export async function sendVerificationEmail(user, rawToken) {
  const url = new URL('/verify-email/', appBaseUrl());
  url.hash = new URLSearchParams({ token: rawToken }).toString();
  const link = url.toString();
  const name = escapeHtml(user.displayName || 'there');

  return sendEmail({
    to: user.email,
    subject: 'Verify your Cubet email',
    html: '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">' +
      '<h1>Welcome to Cubet, ' + name + '.</h1>' +
      '<p>Confirm your email address to finish setting up your account.</p>' +
      '<p><a href="' + escapeHtml(link) + '">Verify email address</a></p>' +
      '<p>This link expires in 24 hours and can only be used once.</p>' +
      '<p>If you did not create a Cubet account, you can ignore this email.</p>' +
      '</div>',
    text: 'Welcome to Cubet. Verify your email address using this link: ' + link +
      '\nThis link expires in 24 hours and can only be used once. If you did not create a Cubet account, ignore this email.',
  });
}

export async function sendPasswordResetEmail(user, rawToken) {
  const url = new URL('/reset-password/', appBaseUrl());
  url.hash = new URLSearchParams({ token: rawToken }).toString();
  const link = url.toString();
  const name = escapeHtml(user.displayName || 'there');

  return sendEmail({
    to: user.email,
    subject: 'Reset your Cubet password',
    html: '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">' +
      '<h1>Password reset requested</h1>' +
      '<p>Hello ' + name + ',</p>' +
      '<p>Use the link below to choose a new Cubet password.</p>' +
      '<p><a href="' + escapeHtml(link) + '">Reset password</a></p>' +
      '<p>This link expires in 1 hour and can only be used once. Your password will not change unless you complete the reset.</p>' +
      '<p>If you did not request this, you can ignore this email.</p>' +
      '</div>',
    text: 'Hello ' + (user.displayName || 'there') + '. Reset your Cubet password using this link: ' + link +
      '\nThis link expires in 1 hour and can only be used once. If you did not request this, ignore this email.',
  });
}

# Cubet Backend

Node.js 22 serverless API for Cubet accounts, sessions, member search and private one-to-one messaging. The service is deployed as Vercel Node functions.

This repository previously contained only Spotify/YouTube OAuth redirect functions. The account and messaging API is a separate Cubet application-auth system; it does not use provider OAuth tokens as Cubet login credentials.

### Vercel Hobby routing

To stay within Vercel Hobby's per-deployment Serverless Function limit, the public `/api/*` endpoints are routed through one function at `api/index.js`. The existing endpoint handlers live under `routes/` and are dispatched without changing their public URLs or their individual validation, authentication, rate limiting, and method checks. The `vercel.json` rewrite preserves the original path in the internal `__cubet_route` parameter.

## Stack

- Vercel Node.js functions
- MongoDB Atlas with Mongoose
- bcrypt password hashing
- short-lived HS256 access JWTs
- opaque rotating refresh tokens stored only as SHA-256 hashes
- Zod request validation
- MongoDB-backed fixed-window rate limits and TTL cleanup

## Environment variables

Configure these in Vercel Project Settings → Environment Variables for Preview and Production as appropriate. Do not commit real values.

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB Atlas connection string |
| `AUTH_ACCESS_TOKEN_SECRET` | Yes | Random secret, at least 32 bytes |
| `CUBET_ALLOWED_ORIGINS` | Yes for browser clients | Comma-separated exact origins |
| `AUTH_COOKIE_DOMAIN` | No | Leave empty for host-only HttpOnly cookies when the browser uses the same-origin API route |
| `AUTH_COOKIE_SAME_SITE` | No | Defaults to `Lax`; keep `Lax` with the same-origin API route |
| `AUTH_REFRESH_TOKEN_DAYS` | No | Defaults to 30; allowed range 1–90 |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Only for legacy provider OAuth | Existing Spotify callback integration |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Only for legacy provider OAuth | Existing YouTube callback integration |
| `PROVIDER_OAUTH_REDIRECT_BASE_URL` | Only for legacy provider OAuth | Explicit backend `*.vercel.app` origin used by provider callback URLs |
| `RESEND_API_KEY` | Yes for registration / recovery mail | Resend API key for transactional email |
| `EMAIL_FROM` | Yes for registration / recovery mail | Sender identity verified with the email provider |
| `APP_BASE_URL` | Yes for account email links | Exact frontend origin used for verification and password-reset links; no legacy fallback |

Generate the access-token secret locally with:

```bash
openssl rand -base64 48
```

Never use the example value in production.

### Vercel hosting and cookie setup

No separately purchased or custom domain is required. Keep the website on `https://cubet.vercel.app` and the API on its Vercel deployment hostname. For browser clients, use a Vercel project-level route scoped to the exact frontend hostname so same-origin `/api/*` requests are forwarded to the API deployment. Configure `CUBET_ALLOWED_ORIGINS` with that exact frontend origin.

Because the browser calls the frontend hostname, leave `AUTH_COOKIE_DOMAIN` empty and keep `AUTH_COOKIE_SAME_SITE=Lax`. The backend's HttpOnly refresh cookie is then host-only on the frontend site. Do not send refresh tokens to JavaScript storage or rely on third-party cookies. For staging, scope the project-level route to the auth Preview hostname only; do not route the live website to the staging API.

For browser refresh and logout requests, the API also requires an exact, allowlisted `Origin` header. CORS response headers alone do not prevent cross-site requests that cause state changes. A browser client must call these endpoints from an origin listed in `CUBET_ALLOWED_ORIGINS`.

For Tauri/mobile clients, send `X-Cubet-Client: native` and include the native `refreshToken` in the JSON body for refresh/logout. Native requests may omit `Origin`, but any supplied origin must still be allowlisted. Store the token using platform-protected secure storage; do not store it in ordinary preferences or localStorage.

### Provider OAuth callback host

The legacy Spotify and YouTube authorization routes create a short-lived state cookie on the API host, then validate it at the provider callback. Keep the authorization-start host and callback host identical. Set `PROVIDER_OAUTH_REDIRECT_BASE_URL` to the exact backend Vercel deployment origin before enabling either provider, then register these callback paths with the providers:

- `<backend-vercel-origin>/api/callback/spotify`
- `<backend-vercel-origin>/api/callback/youtube`

There is no custom-domain or retired-host fallback.

## Database indexes

The schemas declare unique, compound and TTL indexes. Production auto-indexing is disabled. Before enabling traffic on a new database, run:

```bash
npm install
npm run db:indexes
```

This command creates indexes for user email/handle, refresh token hashes and expiry, one-time security-token hashes and expiry, conversation pair keys, message ordering, and rate-limit expiry. Run it after every schema/index change and before deploying that change to Production.

## API

All JSON endpoints return an `error` object with a stable `code` and user-safe `message` for failures. Authenticated endpoints require:

```
Authorization: Bearer <accessToken>
```

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | No | Readiness check including MongoDB ping |
| POST | `/api/auth/register` | No | Create account, issue session and send email verification |
| POST | `/api/auth/login` | No | Sign in and issue session |
| GET | `/api/auth/me` | Yes | Return the signed-in user's public profile |
| POST | `/api/auth/verify-email` | No | Verify email using a one-time token |
| POST | `/api/auth/verification/resend` | Yes | Resend verification to the signed-in user |
| POST | `/api/auth/password/forgot` | No | Request a password-reset email (generic response) |
| POST | `/api/auth/password/reset` | No | Reset password using a one-time token |
| POST | `/api/auth/refresh` | Refresh session | Rotate refresh token |
| POST | `/api/auth/logout` | Refresh session | Revoke refresh token |
| GET | `/api/users/search?q=<term>` | Yes | Find members by display name or handle |
| GET | `/api/conversations` | Yes | List the signed-in user's conversations |
| POST | `/api/conversations` | Yes | Create or return a one-to-one conversation |
| GET | `/api/conversations/:id/messages` | Yes | Read paginated messages and mark received messages read |
| POST | `/api/conversations/:id/messages` | Yes | Send a message to a conversation the user belongs to |

### Register

```json
{
  "email": "listener@example.com",
  "password": "a-long-unique-password",
  "displayName": "Listener",
  "handle": "listener_01"
}
```

`handle` is optional; if omitted, the API creates a unique suggestion from the display name. Passwords must be at least 12 characters and must not exceed bcrypt's 72-byte UTF-8 input limit. Registration also creates a one-time email-verification token and sends a verification link. The response includes `verificationRequired` and `verificationEmailSent`.

### Email verification and recovery

The API sends verification and password-reset messages through Resend's `POST /emails` API. Configure `APP_BASE_URL` explicitly, plus `RESEND_API_KEY` and a verified `EMAIL_FROM` sender. Do not enable public registration until the sender domain is verified and a real inbox test passes. Registration returns a session with `verificationRequired: true` and `verificationEmailSent: true|false`; the client should route unverified users to an email-verification prompt and expose the resend endpoint.

Verification tokens are random, stored only as SHA-256 hashes, expire after 24 hours and are consumed atomically once. Password-reset tokens expire after 1 hour. A successful password reset increments the user's authentication version and revokes every refresh session, invalidating existing access tokens as well.

Member search and messaging endpoints return `403 EMAIL_NOT_VERIFIED` until the account's email is verified. The signed-in user can resend verification with `POST /api/auth/verification/resend`. The verification page should read the `token` value from the URL fragment and POST `{ "token": "..." }` to `/api/auth/verify-email`. The reset page should read the `token` value from its URL fragment, then POST `{ "token": "...", "password": "a-long-unique-password" }` to `/api/auth/password/reset`.

### Login / refresh

`POST /api/auth/login` accepts `email` and `password`. Register and login return an access token with a 15-minute lifetime and set an HttpOnly refresh cookie. Browser requests must use `credentials: 'include'`. Refresh tokens are rotated on every successful refresh; the previous token is revoked.

Native clients add `X-Cubet-Client: native`. The response includes `refreshToken` for secure platform storage. A native refresh request includes that token in the JSON body.

### Create a one-to-one conversation

```json
{ "participantId": "24-character MongoDB user id" }
```

The same member pair resolves to the same conversation. Group conversations are not included in this first API slice.

### Send a message

```json
{ "text": "Found a track that fits your late-night mix." }
```

Message text is trimmed and limited to 4,000 characters. Conversation membership is checked before reads and writes; knowing a conversation ID does not grant access.

## Staging native-session smoke test

Once a staging API deployment and a dedicated **email-verified test account** are available, run the native session smoke test from this repository:

```bash
CUBET_API_BASE_URL=https://<staging-api-origin> \
CUBET_SMOKE_EMAIL=<verified-test-account-email> \
CUBET_SMOKE_PASSWORD=<verified-test-account-password> \
CUBET_SMOKE_ALLOW_SESSION_ROTATION=true \
npm run smoke:auth
```

Use a disposable staging account only; do not run this against a personal/production account. The explicit opt-in is required because the test creates a login session, rotates its refresh token, logs out, and confirms the rotated token is rejected. It does not create accounts, send email, or print credentials/tokens. The test checks API/database readiness, native login, `/api/auth/me`, refresh rotation, the refreshed access token, logout, and post-logout token rejection.

The smoke test uses the `X-Cubet-Client: native` contract. It requires HTTPS except for localhost and refuses to run until the session-rotation opt-in is set. It does not test browser HttpOnly-cookie behavior or email delivery; those need separate staging checks and a real inbox.

## Local development

```bash
npm install
npx vercel dev
```

Set the environment variables in a local `.env` file (ignored by Git). Do not commit secrets.

Run the test suite with:

```bash
npm test
```

## Current scope and production gates

Implemented in this slice:
- Account registration, email verification, password reset and password login
- Short-lived access tokens and rotating refresh sessions
- Refresh-token hashing, revocation and expiry
- Exact-origin CORS, trusted-origin checks for cookie-backed session actions, security headers and rate limiting
- Member search
- Persistent one-to-one conversations and messages
- Per-conversation membership checks and read receipts

Not yet implemented:
- Social login for Cubet accounts
- Group conversations, blocking/reporting and moderation workflow
- Realtime push delivery (the current API is request/response; clients must refresh/poll)
- Production client integration and secure token storage in the native app
- Automated integration tests against a dedicated staging MongoDB database

Do not treat this API as fully production-launched until the environment variables, Production API routing, database indexes, email verification/reset flow, abuse controls and client integration have been configured and tested.

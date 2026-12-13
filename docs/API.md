# API and operations reference

Machine-readable [OpenAPI 3.0 contract](openapi.json): import the file into a local Swagger Editor or compatible API client. The contract documents all 24 operations; it is not a hosted Swagger UI. Do not send real tokens to public documentation services.

Base URL for local development: http://localhost:5000. JSON requests use Content-Type: application/json. Protected endpoints require Authorization: Bearer ACCESS_TOKEN. Browser clients must include credentials for refresh and OAuth cookies and use the configured FRONTEND_URL origin; deploy frontend and API on the same site for the existing SameSite cookie policy.

## Endpoint reference

| Method and path | Authentication | Request fields |
|---|---|---|
| GET /health | None | None; liveness only |
| POST /auth/register | None | email, password, optional firstName, lastName |
| POST /auth/login | None | email, password |
| POST /auth/refresh | Refresh cookie | None |
| POST /auth/logout | Bearer | None |
| GET /auth/profile | Bearer | None |
| PATCH /auth/profile | Bearer | optional firstName, lastName |
| PATCH /auth/password | Bearer | currentPassword, newPassword |
| DELETE /auth/account | Bearer | None |
| POST /auth/verify-email | None | token |
| POST /auth/resend-verification | None | email |
| POST /auth/forgot-password | None | email |
| POST /auth/reset-password | None | token, newPassword |
| POST /auth/mfa/setup | Bearer | None |
| POST /auth/mfa/verify-setup | Bearer | code |
| POST /auth/mfa/login | MFA challenge | mfaToken (or OAuth challenge cookie), code |
| GET /auth/oauth/google | Browser redirect | None |
| GET /auth/oauth/github | Browser redirect | None |
| GET /auth/oauth/google/callback | OAuth state | code, state (provider redirect) |
| GET /auth/oauth/github/callback | OAuth state | code, state (provider redirect) |
| POST /orgs | Bearer | name |
| GET /orgs | Bearer | None |
| GET /orgs/:id/members | Bearer, organization membership | X-Organization-Id header (use the same ID as the path) |
| POST /orgs/:id/members | Bearer, OWNER or ADMIN | X-Organization-Id header; email, role |

An ADMIN may add a MEMBER; OWNER can grant OWNER, ADMIN or MEMBER. The target must already be registered. OAuth callbacks require browser-bound single-use state; verified provider emails do not automatically link an existing account.

## Authentication behavior

- Successful password login returns status: success and data containing user and accessToken, and sets an HttpOnly refreshToken cookie. MFA-required login returns mfaRequired and mfaToken instead.
- Submit a six-digit TOTP code with the MFA challenge to complete authentication. OAuth MFA uses a short-lived HttpOnly cookie rather than a token in the URL.
- Access tokens expire after 15 minutes, refresh tokens after 7 days, MFA challenges after 5 minutes. Refresh rotates the session and cookie; do not replay an old refresh token.
- Logout revokes the session. A successful password reset or password change revokes existing sessions. Password change also clears the current refresh cookie and outstanding recovery tokens; sign in again on every device.
- Response envelopes commonly use status, data or message. Errors use status: error and message; 400 indicates invalid request, 401 invalid authentication, 403 insufficient authorization, and 429 rate limiting.

## Local verification

1. Copy .env.example to .env and provide distinct strong JWT secrets. Never commit .env.
2. Start the local database and Redis: docker compose up -d. These development services bind to loopback.
3. Run npm ci, npx prisma migrate deploy (against a fresh local database), npm run build, npm test -- --runInBand.
4. Start the server using npm run dev. Check GET /health. This endpoint tests liveness, not database readiness.
5. Run node scripts/benchmark-health.mjs for a bounded, loopback-only HTTP benchmark. It reports throughput, p50/p95/p99 and errors for 100 requests at concurrency 10. It is a liveness baseline, not a production authentication throughput measurement.

CI checks backend compilation/unit tests, isolated HTTP and storage integration (including distributed rate limits and migration equivalence), frontend browser smoke tests with mocked API, container startup and production dependency advisories. Live Google/GitHub OAuth, SMTP deliverability, actual production migration and deployment, external penetration testing and sustained load remain unverified. Do not interpret passing CI as a security certification.

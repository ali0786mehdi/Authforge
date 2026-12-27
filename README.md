# AuthForge

**Self-hosted authentication, session management, and organization-level authorization.**

AuthForge is a full-stack identity engineering project that brings account registration, password and social sign-in, multi-factor authentication, account recovery, and role-based access control into a single service. It includes a Next.js dashboard, a TypeScript REST API, and a reproducible Docker deployment.

[![Backend CI](https://github.com/ali0786mehdi/Authforge/actions/workflows/ci.yml/badge.svg)](https://github.com/ali0786mehdi/Authforge/actions/workflows/ci.yml)
[![Frontend CI](https://github.com/ali0786mehdi/Authforge/actions/workflows/frontend.yml/badge.svg)](https://github.com/ali0786mehdi/Authforge/actions/workflows/frontend.yml)
[![Runtime CI](https://github.com/ali0786mehdi/Authforge/actions/workflows/runtime.yml/badge.svg)](https://github.com/ali0786mehdi/Authforge/actions/workflows/runtime.yml)

[Quick start](#quick-start) · [Architecture](#architecture) · [API reference](docs/API.md) · [OpenAPI contract](docs/openapi.json) · [Deployment guide](docs/DEPLOYMENT.md) · [Verification](#verification)

## Why AuthForge?

Building authentication is more than issuing a JWT. A dependable identity service must handle token replay, concurrent session rotation, recovery-token exposure, organization boundaries, provider callbacks, and abuse across multiple instances.

AuthForge explores these problems through a layered backend, persistent session records, atomic database operations, shared Redis security state, and automated regression tests. It is intended as a reusable foundation for applications that integrate its REST API, not a drop-in replacement for a standards-compliant identity provider.

## Capabilities

| Area | Implemented behavior |
| --- | --- |
| Identity | Registration, password login, profile management, account deletion |
| Sessions | Short-lived JWT access tokens, rotating refresh cookies, session expiry and revocation |
| Social login | Google and GitHub OAuth callbacks with browser-bound, expiring, single-use state and verified provider email |
| MFA | TOTP enrollment, AES-256-GCM secret storage, challenge verification and atomic challenge consumption |
| Recovery | Email verification and password reset with SHA-256 token digests at rest |
| Authorization | Organization membership and Owner, Admin, Member roles |
| Abuse prevention | Atomic Redis-backed rate limits shared across API instances |
| Operations | Structured logs, health endpoint, database migrations, CI and Docker deployment |

Live OAuth and SMTP functionality requires separately configured provider credentials.

## Architecture

```mermaid
flowchart TD
    Browser[Browser] --> Proxy[Caddy HTTPS reverse proxy]
    Proxy --> Web[Next.js dashboard]
    Proxy --> API[Express REST API]
    Web -->|HTTPS and credentials| API
    API --> Middleware[Validation / authentication / rate limits]
    Middleware --> Controllers
    Controllers --> Services
    Services --> Repositories
    Repositories --> DB[(PostgreSQL)]
    Middleware --> Cache[(Redis)]
    Services --> Cache
    Services --> Providers[Google / GitHub / SMTP]
```

PostgreSQL is the durable source of truth for users, memberships, OAuth identities, sessions and recovery-token digests. Redis maintains expiring rate-limit counters, token blacklists and single-use authentication challenges. API instances share these stores rather than relying on local session state.

### Authentication lifecycle

1. The client submits credentials. Rate limits and request validation run before authentication.
2. The service verifies the bcrypt password hash. Accounts with MFA receive a temporary challenge, not a full session.
3. Successful authentication creates a session and issues a 15-minute access token and a seven-day HttpOnly refresh cookie.
4. Protected requests validate token type, signature, expiration and active session ownership.
5. Refresh atomically revokes the previous session and creates its replacement. Logout and successful password reset revoke sessions.

Password changes, password resets, session issuance and refresh serialize on the same PostgreSQL user-row lock. A reset therefore either revokes a replacement session created earlier or prevents the stale refresh from creating it. A credential version binds password/OAuth login and MFA challenges to the authentication state observed during verification; resets, password changes and enabling MFA advance it. Stale sign-in attempts must start over. Profile changes do not advance the version.

For an existing database, deploy the additive Prisma migration before running the updated API (and regenerate the Prisma client). Outstanding MFA challenges minted by older API versions are rejected and users can sign in again. Existing sessions remain valid until revoked or expired; avoid running old and new auth writers together during rollout.

### Security decisions

- Separate JWT secrets and explicit token purposes prevent access, refresh and MFA tokens from being used interchangeably.
- Refresh rotation and recovery-token consumption use conditional database transactions.
- OAuth state is bound to the browser and consumed once. Existing accounts are not silently linked by email.
- Recovery tokens are stored as SHA-256 digests; raw tokens are sent only through the email delivery path. Old plaintext recovery links issued before the migration require replacement.
- Organization routes enforce membership, roles and matching path/header identifiers.
- Validated request bodies discard unknown properties; new passwords are bounded to bcrypt's 72-byte limit.
- Production cookies use HttpOnly and Secure attributes; same-site frontend and API deployment is required.
- Redis rate limiting fails closed on store failure. Authentication headers and cookies are redacted from structured logs.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS, Framer Motion, TanStack Query |
| Backend | Node.js 22, Express, TypeScript, Zod |
| Storage | PostgreSQL, Prisma, Redis |
| Security | JWT (HS256), bcrypt, OAuth 2.0 sign-in, TOTP |
| Verification | Jest, Supertest, Playwright, GitHub Actions |
| Deployment | Docker, Docker Compose, Caddy |

## Quick start

**Requirements:** Node.js 22, npm, Docker Engine or Docker Desktop, and Docker Compose v2.

```bash
git clone https://github.com/ali0786mehdi/Authforge.git
cd Authforge
npm ci
```

Copy the environment template to `.env` (`cp .env.example .env` on Bash; `Copy-Item .env.example .env` in PowerShell). Replace both JWT secrets and set MFA_ENCRYPTION_KEY with independent random values:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Run that command separately for each secret. The example PostgreSQL and Redis URLs match the local Compose services. Never commit actual credentials.

Start the infrastructure and initialize a **fresh** local database:

```bash
docker compose up -d
npx prisma migrate deploy
npm run build
npm run dev
```

In a second terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

The frontend defaults to `http://localhost:3000`, the API to `http://localhost:5000`. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` if the backend address differs. For local development without SMTP, verification and reset links are printed in development logs only; treat those logs as sensitive.

| Address | Purpose |
| --- | --- |
| http://localhost:3000 | AuthForge dashboard |
| http://localhost:5000/health | API liveness |

For an existing database initialized with `prisma db push`, follow the migration baselining instructions in [the deployment guide](docs/DEPLOYMENT.md) before applying the initial migration.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Authenticate or obtain MFA challenge |
| POST | `/auth/refresh` | Rotate refresh session |
| POST | `/auth/logout` | Revoke session |
| GET / PATCH | `/auth/profile` | View or update profile |
| POST | `/auth/forgot-password` | Request recovery |
| POST | `/auth/reset-password` | Reset password |
| POST | `/auth/verify-email` | Confirm email |
| POST | `/auth/mfa/login` | Complete MFA authentication |
| GET | `/auth/oauth/google` | Start Google sign-in |
| GET | `/auth/oauth/github` | Start GitHub sign-in |
| GET / POST | `/orgs` | List or create organizations |
| GET / POST | `/orgs/:id/members` | List or add members |

Protected routes accept `Authorization: Bearer <access-token>`. Browser refresh requests require credentials so the refresh cookie is included. Organization member routes also require an `X-Organization-Id` header matching the path.

See the [complete API and operations reference](docs/API.md) for request fields and authentication behavior.

## Verification

```bash
npm ci
npm run build
npm test -- --runInBand
```

For the frontend browser tests, use a separate terminal:

```bash
cd frontend
npm ci
NEXT_PUBLIC_API_URL=http://localhost:3000 npm run build
npx playwright install chromium
npm run test:e2e
```

On PowerShell, set `$env:NEXT_PUBLIC_API_URL = "http://localhost:3000"` before building instead of the inline Bash assignment.

The protected main branch requires five CI jobs:

| Check | Verification |
| --- | --- |
| build | Backend compilation and regression tests |
| storage-integration | Real PostgreSQL/Redis, migration equivalence, concurrent token use and HTTP authentication flows |
| frontend | Production frontend build, Chromium tests and dependency audit |
| docker | Non-root container execution, frontend image, proxy/Compose configuration and local runtime smoke tests |
| dependency-audit | Backend production dependency advisories at moderate severity or higher |

See [GitHub Actions](https://github.com/ali0786mehdi/Authforge/actions) for current results. Browser tests mock API responses; HTTP integration tests exercise real storage with test email delivery substituted.

### Local benchmark

```bash
node scripts/benchmark-health.mjs
```

A bounded loopback-only benchmark measures 100 liveness requests at concurrency 10 and reports throughput, latency percentiles and errors. This is not a benchmark of password hashing, authenticated endpoints or production traffic.

## Deployment

The repository includes an HTTPS deployment stack for a fresh Linux VPS with two same-site DNS names, persistent PostgreSQL and Redis, a migration service, the API and frontend containers, and Caddy.

```bash
cp .env.production.example .env.production
chmod 600 .env.production
# Fill in domains, independent secrets, and optional provider credentials.
docker compose --env-file .env.production -f compose.production.yml config --quiet
docker compose --env-file .env.production -f compose.production.yml up -d --build
```

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for DNS, TLS, OAuth callbacks, SMTP, backup, existing database migration and smoke-test instructions. Do not expose database or Redis ports to the internet. The included configuration assumes exactly one trusted Caddy proxy hop.

## Repository layout

```text
Authforge/
├── src/
│   ├── controllers/    # HTTP request handling
│   ├── services/       # Authentication and business logic
│   ├── repositories/   # Database access and transactions
│   ├── middleware/     # Authentication, RBAC and rate limits
│   ├── routes/         # REST endpoints
│   ├── validators/     # Input schemas
│   ├── config/         # Environment configuration
│   └── utils/          # JWT, Redis, logging and mail utilities
├── frontend/           # Next.js dashboard and browser tests
├── prisma/             # Schema and checked-in migrations
├── tests/              # Backend unit and integration tests
├── scripts/            # Local runtime benchmark
├── deploy/             # Reverse proxy configuration
├── docs/               # API and deployment guides
├── .github/workflows/  # Required CI jobs
├── Dockerfile
├── docker-compose.yml
└── compose.production.yml
```

## Scope and roadmap

AuthForge is an engineering foundation, not a certified production identity provider. It does not currently implement an OAuth authorization server, OpenID Connect, SAML, or passkeys. The dashboard keeps access tokens in memory and restores sessions using HttpOnly refresh cookies; MFA secrets are encrypted using AES-256-GCM; legacy plaintext secrets are upgraded after successful verification. Independent security review is necessary before using it for high-risk workloads.

- [x] OpenAPI 3.0 contract (importable into Swagger tools)
- [ ] Hosted interactive API explorer
- [x] Memory-only browser access tokens
- [ ] Planned MFA key rotation and broader cross-tab session coordination
- [ ] Explicit authenticated provider account linking
- [ ] Structured security audit events and observability
- [ ] Development dependency remediation
- [ ] Live provider integration tests and sustained authenticated load tests
- [ ] Independent security assessment

## Contributing

Create a feature or fix branch, make focused changes, and open a pull request. All required checks must pass before squash merging into the protected main branch. Include regression tests for security-sensitive changes; never include credentials, raw tokens or personal data in commits or reports.

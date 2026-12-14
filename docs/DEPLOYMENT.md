# Self-hosting AuthForge

This deployment targets a **fresh Linux VPS** with Docker Engine, Compose v2, and two public DNS names on the same registrable domain. It is not a managed identity provider or a certified production deployment.

## 1. Prepare the host

Use a server with at least 2 vCPU and 4 GB RAM for building both images (more for sustained traffic). Install Docker Engine and the Compose plugin using the official instructions for your Linux distribution. Allow SSH from trusted IP addresses and inbound TCP 80/443 (UDP 443 is optional for HTTP/3). Do not expose 5432, 6379, 3000 or 5000 publicly.

Create DNS A records for `auth.example.com` and `api.auth.example.com` pointing to the server's public IPv4 address. Only add AAAA records if IPv6 works. Replace example domains with your own. Both names must be HTTPS and same-site for browser refresh cookies.

## 2. Get the code and generate secrets

```sh
git clone https://github.com/ali0786mehdi/Authforge.git
cd Authforge
cp .env.production.example .env.production
chmod 600 .env.production
```

Generate five independent values, one for each secret:

```sh
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 32
```

Edit `.env.production`: set APP_DOMAIN, API_DOMAIN, POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET JWT_REFRESH_SECRET and MFA_ENCRYPTION_KEY. Keep this file outside Git history. Hex database/cache passwords avoid URI escaping issues. Do not regenerate these values on every deployment.

## 3. Optional external providers

Register separate Google and GitHub OAuth applications. Configure the exact callback URLs:

- `https://api.auth.example.com/auth/oauth/google/callback`
- `https://api.auth.example.com/auth/oauth/github/callback`

Set the corresponding client IDs and secrets. For Google, configure the consent screen and authorized users according to the app's publishing status. Existing accounts are not automatically linked by email.

Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and EMAIL_FROM using an authenticated sender at your mail provider. Configure domain verification, SPF/DKIM/DMARC where required. Verification and reset emails cannot be delivered without working SMTP.

## 4. Deploy a fresh database

```sh
docker compose --env-file .env.production -f compose.production.yml config --quiet
docker compose --env-file .env.production -f compose.production.yml up -d --build
docker compose --env-file .env.production -f compose.production.yml ps -a
docker compose --env-file .env.production -f compose.production.yml logs migrate
```

The one-shot migration service must exit 0; API startup depends on that result and Redis health. Caddy obtains certificates when public DNS and inbound ports are correct. PostgreSQL and Redis use persistent volumes on an internal network and do not publish ports.

If adopting an existing database created with `prisma db push`, **do not blindly run the initial migration**. Back up the database, compare it with the checked-in migration, and baseline the verified matching migration using `prisma migrate resolve --applied 20261213000000_initial` before starting the API. Resolve only after checking actual schema equivalence.

## 5. Smoke-test

```sh
curl -fsS https://api.auth.example.com/health
curl -i https://api.auth.example.com/auth/profile
curl -I https://auth.example.com/login
```

Expect a health response with status ok, a 401 from an unauthenticated profile request, and a successful login page. Then register a test account, confirm email delivery, sign in, enable MFA, test password recovery and sign out. Test Google and GitHub separately if configured. Check browser console and network for CORS/cookie failures. Do not use real customer data for smoke tests.

## 6. Updates and backups

Take an encrypted PostgreSQL backup before upgrades, and test restore in an isolated database. Example shell command (backup file contains sensitive user data):

```sh
umask 077
docker compose --env-file .env.production -f compose.production.yml exec -T postgres pg_dump -U authforge -d authforge -Fc > authforge-backup.dump
git pull --ff-only
docker compose --env-file .env.production -f compose.production.yml up -d --build
docker compose --env-file .env.production -f compose.production.yml ps -a
```

Keep previous deploy revisions and schema-compatible rollback plans. Never run `down -v` on a live deployment unless intentionally destroying all data. Avoid exposing Compose config output containing credentials. Keep OS and container images patched, rotate secrets with a session invalidation plan, monitor health and errors, and configure regular encrypted off-host backups.

## Limitations

The checked-in deployment uses one directly exposed Caddy proxy; TRUST_PROXY_HOPS=1 assumes exactly that topology and the API is not reachable directly from the public internet. Reconfigure trusted proxies if inserting a CDN or another proxy. Next.js public API URL is baked into the frontend image at build time. AuthForge currently supports its own dashboard and APIs; it is not an OAuth authorization server for issuing third-party client credentials, not an OpenID Connect provider, and does not implement SAML. Cross-tab session coordination, live provider integration, production load testing and independent security review require further attention before handling high-risk workloads.

MFA_ENCRYPTION_KEY is a separate 64-character hexadecimal encryption key. Preserve it securely across restarts and include it in protected backup procedures. Losing it prevents decryption of enrolled MFA secrets; rotating it requires a planned re-encryption process. Legacy plaintext MFA secrets are upgraded after successful verification, not by a bulk migration.

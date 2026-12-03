# EduSec Backend — Single-Administrator Authentication & Security Guide

EduSec's Spring Boot 4.1.1 backend enforces a single-administrator session authentication model backed by `admin_sessions` (PostgreSQL via Flyway `V2__admin_sessions.sql` in production, SQLite in local dev/test), BCrypt password hashing, HttpOnly cookies, synchronizer CSRF protection, and a trusted Cloudflare Worker proxy boundary.

## 1. Required Environment Variables

| Variable | Required in Production | Default (Local) | Description |
| :--- | :--- | :--- | :--- |
| `EDUSEC_ADMIN_USERNAME` | Yes | `""` | Single authorized administrator username. |
| `EDUSEC_ADMIN_PASSWORD_HASH` | Yes | `""` | BCrypt hash (`$2a$`, `$2b$`, or `$2y$`) of the administrator password. Plaintext passwords are never stored. |
| `EDUSEC_PROXY_REQUIRE_SECRET` | Yes (`true`) | `false` | Requires `X-EduSec-Proxy-Secret` on all non-health browser/API endpoints. |
| `EDUSEC_PROXY_SECRET` | Yes | `""` | High-entropy shared secret sent by the trusted Cloudflare Worker. |
| `EDUSEC_TRUSTED_ORIGINS` | Yes | Localhost Vite/3000 + Workers origin | Comma-separated origins allowed for `Origin`/`Referer` checks on login and mutating requests. |
| `EDUSEC_AUTH_INGEST_KEY` | Recommended | `""` | Dedicated secret accepted via `X-EduSec-Ingest-Key` strictly on `POST /api/v1/events`. |
| `EDUSEC_CSRF_SECRET` | Optional | Derived if unset | Optional secret used to deterministically re-derive a session's CSRF token on `GET /api/v1/auth/me` across restarts. |
| `EDUSEC_AUTH_ENABLED` | Yes (`true`) | `true` | Master toggle (`false` is prohibited in `prod`/`production` profiles). |
| `EDUSEC_SESSION_COOKIE_NAME` | `__Host-edusec_session` | `__Host-edusec_session` | Session cookie name. Use `edusec_session` for local plain HTTP only. |
| `EDUSEC_SESSION_COOKIE_SECURE` | `true` | `true` | Marks the session cookie `Secure`. Set `false` only for local HTTP development. |
| `EDUSEC_SESSION_COOKIE_SAME_SITE` | `Lax` | `Lax` | Cookie `SameSite` policy (`Lax` or `Strict`). |
| `EDUSEC_SESSION_ABSOLUTE_LIFETIME` | Optional | `8h` | Maximum session lifetime from login. |
| `EDUSEC_SESSION_IDLE_TIMEOUT` | Optional | `30m` | Maximum inactivity window before session expiration. |
| `EDUSEC_SESSION_TOUCH_THROTTLE` | Optional | `60s` | Minimum interval between `last_seen_at` DB updates. |
| `EDUSEC_TRUSTED_PROXIES` | Optional | `127.0.0.1,::1` | Trusted upstream proxy IPs/CIDRs for `X-Forwarded-For` parsing. |

---

## 2. Generating a Local Administrator BCrypt Hash & `.env.local`

Generate a BCrypt hash locally (for example using Python or `htpasswd`):

```bash
python3 -c 'import bcrypt, getpass; print(bcrypt.hashpw(getpass.getpass().encode(), bcrypt.gensalt(rounds=12)).decode())'
```

### Option A (Recommended): Gitignored `backend-java/.env.local`

Copy `backend-java/.env.example` to `backend-java/.env.local` (which is gitignored, excluded from Docker images via `.dockerignore`, and never packaged into `target/*.jar`):

```dotenv
PORT=8085
EDUSEC_AUTH_ENABLED=true
EDUSEC_ADMIN_USERNAME=admin
EDUSEC_ADMIN_PASSWORD_HASH=$2b$12$...
EDUSEC_TRUSTED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
EDUSEC_PROXY_REQUIRE_SECRET=false
EDUSEC_SESSION_COOKIE_NAME=edusec_session
EDUSEC_SESSION_COOKIE_SECURE=false
```

`LocalEnvEnvironmentPostProcessor` loads `.env.local` automatically **only** in local non-production runs (skipping automatically when `prod`/`production` profiles, Render markers, PostgreSQL `EDUSEC_DB_URL`, or `EDUSEC_PROXY_REQUIRE_SECRET=true` are active). OS environment variables always override `.env.local`.

### Option B: Shell `export`

Export the credentials without committing them (**always use single quotes `'...'`** around `$2b$12$...` hashes so bash/zsh does not expand `$2` or `$1`):

```bash
export PORT=8085
export EDUSEC_ADMIN_USERNAME=admin
export EDUSEC_ADMIN_PASSWORD_HASH='$2b$12$...' # single quotes required!
export EDUSEC_AUTH_INGEST_KEY='your-collector-ingest-key'
```

---

## 3. Local HTTP Cookie Configuration

Browsers reject `__Host-` cookies unless `Secure=true` over HTTPS. For local plain HTTP development on `http://localhost:8085` (with frontend on `http://localhost:5173`):

```bash
export EDUSEC_SESSION_COOKIE_NAME=edusec_session
export EDUSEC_SESSION_COOKIE_SECURE=false
export EDUSEC_TRUSTED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

---

## 4. Login, Session, and CSRF Flow

1. **Login (`POST /api/v1/auth/login`)**:
   - Enforces `Origin`/`Referer` check against `EDUSEC_TRUSTED_ORIGINS`, per-IP sliding-window rate limiting (`429 Too Many Requests`), and BCrypt verification (`401 Unauthorized` with generic error message on mismatch).
   - Creates a row in `admin_sessions` storing only SHA-256 digests (`token_hash`, `csrf_token_hash`).
   - Sets an `HttpOnly`, `SameSite=Lax`, `Path=/` (no `Domain` attribute) cookie containing the raw session token, and returns JSON `{ authenticated, username, role, csrf_token, expires_at }` (never returning the session token in JSON).
2. **Session Restoration (`GET /api/v1/auth/me`)**:
   - Validates the session cookie (non-revoked, within 8h absolute lifetime and 30m idle timeout) and returns `{ authenticated, username, role, csrf_token, expires_at }`.
3. **Authenticated State-Changing Requests (`POST`, `PUT`, `PATCH`, `DELETE`)**:
   - Require valid `Origin`/`Referer` matching `EDUSEC_TRUSTED_ORIGINS` and `X-EduSec-CSRF: <csrf_token>` matching the stored `csrf_token_hash` via constant-time comparison.
4. **Logout (`POST /api/v1/auth/logout`)**:
   - Requires valid session cookie, trusted origin, and valid `X-EduSec-CSRF`.
   - Marks `revoked_at` on the database session and clears the cookie using matching attributes (`Max-Age=0`).

---

## 5. Collector Ingest-Key Configuration

- Set `EDUSEC_AUTH_INGEST_KEY` on both the backend and the Linux collector daemon (`collector/`).
- The collector sends `X-EduSec-Ingest-Key` strictly to `POST /api/v1/events`.
- Collector credentials are rejected (`403 Forbidden`) on `GET` endpoints and all administrative endpoints.

---

## 6. Stage 4 Cloudflare Worker Proxy Contract

When deploying behind the Stage 4 Cloudflare Worker same-origin `/api/*` proxy:

- Worker strips any client-supplied `X-EduSec-Proxy-Secret`, `X-EduSec-Admin-Key`, `X-EduSec-API-Key`, and untrusted forwarding headers.
- Worker sets:
  - `X-EduSec-Proxy-Secret: <EDUSEC_PROXY_SECRET>` (validated in constant time by the backend).
  - `CF-Connecting-IP` / `X-Forwarded-For` with the true client IP.
  - Preserves browser `Origin`, `Referer`, `Cookie`, and `X-EduSec-CSRF` headers.
- Direct public requests to `/api/v1/**` (other than `GET /api/v1/health` and collector `POST /api/v1/events` authenticated with `X-EduSec-Ingest-Key`) are rejected with `403 Forbidden` when `EDUSEC_PROXY_REQUIRE_SECRET=true`.

---

## 7. Production Fail-Closed Requirements

When `spring.profiles.active` includes `prod` or `production`, startup aborts (`IllegalStateException`) if any of the following hold:

- `edusec.auth.enabled` is `false`
- `EDUSEC_ADMIN_USERNAME` is blank
- `EDUSEC_ADMIN_PASSWORD_HASH` is blank or not a valid BCrypt hash
- `EDUSEC_PROXY_REQUIRE_SECRET` is not `true` or `EDUSEC_PROXY_SECRET` is blank
- `EDUSEC_SESSION_COOKIE_SECURE` is `false` or `EDUSEC_SESSION_COOKIE_NAME` is not `__Host-edusec_session`
- `EDUSEC_TRUSTED_ORIGINS` has no valid origins

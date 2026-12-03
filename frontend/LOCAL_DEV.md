# EduSec Local Development Setup (Stage 4: Same-Origin Vite Proxy + Auth)

## 1. Local Architecture

In local development, Vite runs on `http://localhost:5173` (or `http://127.0.0.1:5173`) and proxies all `/api/*` requests same-origin to the Spring Boot backend on `http://127.0.0.1:8085`.

Because local development uses plain HTTP, configure the backend with non-`__Host-` HTTP cookie settings (`edusec_session`, `Secure=false`) while keeping production defaults (`__Host-edusec_session`, `Secure=true`, `EDUSEC_PROXY_REQUIRE_SECRET=true`) untouched.

---

## 2. Backend Environment Variables (Local Development Example)

Generate a local BCrypt password hash (never commit real secrets or production hashes):

```bash
python3 -c 'import bcrypt; print(bcrypt.hashpw(b"replace-with-local-dev-password", bcrypt.gensalt(rounds=12)).decode())'
```

Export local-only development variables before starting the backend:

```bash
export PORT=8085
export EDUSEC_AUTH_ENABLED=true
export EDUSEC_ADMIN_USERNAME=admin
export EDUSEC_ADMIN_PASSWORD_HASH='<paste-bcrypt-hash-here>'
export EDUSEC_AUTH_INGEST_KEY='<local-collector-ingest-key-placeholder>'
export EDUSEC_CSRF_SECRET='<local-csrf-secret-placeholder>'
export EDUSEC_TRUSTED_ORIGINS='http://localhost:5173,http://127.0.0.1:5173'
export EDUSEC_PROXY_REQUIRE_SECRET=false
export EDUSEC_PROXY_SECRET='<local-proxy-secret-placeholder>'
export EDUSEC_SESSION_COOKIE_NAME=edusec_session
export EDUSEC_SESSION_COOKIE_SECURE=false
```

Start the backend:

```bash
cd backend-java
mvn spring-boot:run
```

---

## 3. Start Frontend (Same-Origin Vite Dev Proxy)

```bash
cd frontend
npm run dev
```

Visit `http://localhost:5173` or `http://127.0.0.1:5173` and sign in with `EDUSEC_ADMIN_USERNAME` and the local password.

---

## 4. Production Reference (Stage 5 Cutover — Not Yet Active)

Production uses Cloudflare Workers (`worker/src/index.ts` + `worker/wrangler.example.jsonc`) with:
- `EDUSEC_SESSION_COOKIE_NAME=__Host-edusec_session`
- `EDUSEC_SESSION_COOKIE_SECURE=true`
- `EDUSEC_PROXY_REQUIRE_SECRET=true`
- `EDUSEC_PROXY_SECRET` matching Cloudflare Worker secret `PROXY_SECRET`
- `EDUSEC_TRUSTED_ORIGINS=https://edusec.sauravdhapola17.workers.dev`

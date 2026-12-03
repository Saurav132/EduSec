# EduSec Cloudflare Worker `/api/*` Proxy (Stage 4 Local Implementation)

This directory contains the local Cloudflare Worker reverse-proxy implementation prepared in Stage 4 to terminate same-origin `/api/*` traffic and forward it safely to the Spring Boot backend.

## Repository Hosting Finding

Inspection of the repository showed no existing `wrangler.toml`, `wrangler.jsonc`, or Worker entrypoint; the current `https://edusec.sauravdhapola17.workers.dev` host deploys `frontend/dist` directly as static assets without a checked-in Worker script.

Because replacing the live Cloudflare Workers deployment model is out of scope for Stage 4 (no Cloudflare deployment in this stage), this Worker proxy is implemented standalone under `worker/` alongside [wrangler.example.jsonc](file:///home/saurav/Desktop/EduSec/worker/wrangler.example.jsonc).

## Proxy Behavior ([src/index.ts](file:///home/saurav/Desktop/EduSec/worker/src/index.ts))

- Intercepts `/api` and `/api/*` requests and forwards method, path, query string, body, `Cookie`, `X-EduSec-CSRF`, `Origin`, `Referer`, and content headers to `env.BACKEND_ORIGIN`.
- Strips any client-supplied `X-EduSec-Proxy-Secret`, `X-EduSec-Admin-Key`, `X-EduSec-API-Key`, `Host`, and untrusted forwarding headers (`X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Real-IP`, `Forwarded`, `True-Client-IP`, `CF-Connecting-IP`).
- Injects `X-EduSec-Proxy-Secret` from Worker-only secret binding `env.PROXY_SECRET` and trusted `CF-Connecting-IP` / `X-Forwarded-For` metadata from the Cloudflare edge request.
- Preserves all upstream `Set-Cookie` headers and enforces `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0` on every API response.
- Returns `503` if `BACKEND_ORIGIN` or `PROXY_SECRET` is missing/invalid, and `502` if the upstream fetch fails.
- Delegates non-API routes to `env.ASSETS.fetch(request)`.

## Required Stage 5 Deployment Integration

Before enabling Stage 3/4 authentication in production (Stage 5):

1. Build the frontend (`cd frontend && npm run build`) so `frontend/dist` contains `/api/v1` same-origin calls.
2. Create an active `wrangler.jsonc` (modeled after `wrangler.example.jsonc`) with `"run_worker_first": ["/api/*"]`, `"binding": "ASSETS"`, `"not_found_handling": "single-page-application"`, and `BACKEND_ORIGIN="https://edusec-backend.onrender.com"`.
3. Provision the shared proxy secret in Cloudflare Worker secrets:
   ```bash
   wrangler secret put PROXY_SECRET
   ```
   (must match `EDUSEC_PROXY_SECRET` on Render with `EDUSEC_PROXY_REQUIRE_SECRET=true`).

## Running Local Worker Proxy Unit Tests

```bash
node -e "const { createJiti } = require('./frontend/node_modules/jiti'); const jiti = createJiti(process.cwd() + '/test.js'); jiti('./worker/tests/proxy.test.ts');"
```

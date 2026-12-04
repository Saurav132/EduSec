# EduSec Cloudflare Worker `/api/*` Proxy

This directory contains the Cloudflare Worker reverse-proxy implementation that terminates same-origin `/api/*` traffic and forwards it to the Spring Boot backend while serving static frontend assets via `ASSETS`.

## Proxy Behavior ([src/index.ts](file:///home/saurav/Desktop/EduSec/worker/src/index.ts))

- Intercepts `/api` and `/api/*` requests and forwards method, path, query string, body, `Cookie`, `X-EduSec-CSRF`, `X-EduSec-Ingest-Key`, `Origin`, `Referer`, and content headers to `env.BACKEND_ORIGIN`.
- Strips any client-supplied `X-EduSec-Proxy-Secret`, `X-EduSec-Admin-Key`, `X-EduSec-API-Key`, `Host`, and untrusted forwarding headers (`X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Real-IP`, `Forwarded`, `True-Client-IP`, `CF-Connecting-IP`).
- Sets trusted `CF-Connecting-IP` / `X-Forwarded-For` metadata from the Cloudflare edge request when present.
- Preserves all upstream `Set-Cookie` headers and enforces `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0` on every API response.
- Returns `503` if `BACKEND_ORIGIN` is missing/invalid, and `502` if the upstream fetch fails.
- Delegates non-API routes to `env.ASSETS.fetch(request)`.

## Required Deployment Integration

Before deploying to Cloudflare Workers:

1. Build the frontend (`cd frontend && npm run build`) so `frontend/dist` contains `/api/v1` same-origin calls.
2. Ensure [wrangler.jsonc](file:///home/saurav/Desktop/EduSec/worker/wrangler.jsonc) defines `"run_worker_first": ["/api/*"]`, `"binding": "ASSETS"`, `"not_found_handling": "single-page-application"`, and `BACKEND_ORIGIN="https://edusec-backend.onrender.com"`.

## Running Local Worker Proxy Unit Tests

```bash
node -e "const { createJiti } = require('./frontend/node_modules/jiti'); const jiti = createJiti(process.cwd() + '/test.js'); jiti('./worker/tests/proxy.test.ts');"
```

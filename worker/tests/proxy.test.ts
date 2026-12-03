import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import worker, { type WorkerEnv } from '../src/index.ts';

describe('EduSec Cloudflare Worker /api/* proxy', () => {
  const originalFetch = globalThis.fetch;

  it('forwards /api/* requests to BACKEND_ORIGIN, strips untrusted headers, injects secret, preserves cookies and disables caching', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      });
      headers.append('Set-Cookie', '__Host-edusec_session=abc123; Path=/; HttpOnly; Secure; SameSite=Lax');
      return new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers,
      });
    }) as typeof fetch;

    try {
      const env: WorkerEnv = {
        BACKEND_ORIGIN: 'https://edusec-backend.onrender.com/',
        PROXY_SECRET: 'worker-secret-top-confidential',
      };

      const req = new Request('https://edusec.sauravdhapola17.workers.dev/api/v1/auth/login?foo=bar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://edusec.sauravdhapola17.workers.dev',
          Cookie: '__Host-edusec_session=old-cookie',
          'X-EduSec-CSRF': 'csrf-123',
          'X-EduSec-Proxy-Secret': 'spoofed-client-secret',
          'X-EduSec-Admin-Key': 'spoofed-admin-key',
          'X-EduSec-API-Key': 'spoofed-api-key',
          'X-Forwarded-For': '1.2.3.4, 5.6.7.8',
          'CF-Connecting-IP': '198.51.100.42',
        },
        body: JSON.stringify({ username: 'admin', password: 'pw' }),
      });

      const res = await worker.fetch(req, env);
      assert.equal(res.status, 200);
      assert.equal(capturedUrl, 'https://edusec-backend.onrender.com/api/v1/auth/login?foo=bar');
      assert.equal(capturedInit?.method, 'POST');
      assert.equal(capturedInit?.redirect, 'manual');

      const forwardedHeaders = new Headers(capturedInit?.headers);
      assert.equal(forwardedHeaders.get('x-edusec-proxy-secret'), 'worker-secret-top-confidential');
      assert.equal(forwardedHeaders.get('x-edusec-admin-key'), null);
      assert.equal(forwardedHeaders.get('x-edusec-api-key'), null);
      assert.equal(forwardedHeaders.get('x-forwarded-for'), '198.51.100.42');
      assert.equal(forwardedHeaders.get('cf-connecting-ip'), '198.51.100.42');
      assert.equal(forwardedHeaders.get('cookie'), '__Host-edusec_session=old-cookie');
      assert.equal(forwardedHeaders.get('x-edusec-csrf'), 'csrf-123');
      assert.equal(forwardedHeaders.get('origin'), 'https://edusec.sauravdhapola17.workers.dev');

      // Response disables caching and preserves Set-Cookie
      assert.equal(res.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, private');
      assert.equal(res.headers.get('pragma'), 'no-cache');
      assert.equal(res.headers.get('expires'), '0');
      assert.match(res.headers.get('set-cookie') || '', /__Host-edusec_session=abc123/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('strips untrusted X-Forwarded-For when CF-Connecting-IP is absent', async () => {
    let forwardedHeaders = new Headers();
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      forwardedHeaders = new Headers(init?.headers);
      return new Response('[]', { status: 200 });
    }) as typeof fetch;

    try {
      const env: WorkerEnv = {
        BACKEND_ORIGIN: 'https://edusec-backend.onrender.com',
        PROXY_SECRET: 'worker-secret',
      };
      const req = new Request('https://edusec.sauravdhapola17.workers.dev/api/v1/events', {
        method: 'GET',
        headers: {
          'X-Forwarded-For': '203.0.113.99',
          'X-Real-IP': '203.0.113.99',
          Forwarded: 'for=203.0.113.99',
        },
      });
      await worker.fetch(req, env);
      assert.equal(forwardedHeaders.get('x-forwarded-for'), null);
      assert.equal(forwardedHeaders.get('x-real-ip'), null);
      assert.equal(forwardedHeaders.get('forwarded'), null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns 503 without leaking secrets when BACKEND_ORIGIN or PROXY_SECRET is missing', async () => {
    const req = new Request('https://edusec.sauravdhapola17.workers.dev/api/v1/health');
    const res1 = await worker.fetch(req, { BACKEND_ORIGIN: 'https://edusec-backend.onrender.com' });
    assert.equal(res1.status, 503);
    assert.equal(res1.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, private');

    const res2 = await worker.fetch(req, { PROXY_SECRET: 'secret-value' });
    assert.equal(res2.status, 503);
    const body2 = await res2.text();
    assert.ok(!body2.includes('secret-value'));
  });

  it('returns 502 with no-store when backend is unreachable', async () => {
    globalThis.fetch = (async () => {
      throw new Error('Upstream connection timed out');
    }) as typeof fetch;

    try {
      const req = new Request('https://edusec.sauravdhapola17.workers.dev/api/v1/auth/me');
      const res = await worker.fetch(req, {
        BACKEND_ORIGIN: 'https://edusec-backend.onrender.com',
        PROXY_SECRET: 'worker-secret',
      });
      assert.equal(res.status, 502);
      assert.equal(res.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, private');
      const body = await res.text();
      assert.ok(!body.includes('worker-secret'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('delegates non-API and static asset routes to ASSETS binding', async () => {
    let assetCalledWith = '';
    const env: WorkerEnv = {
      BACKEND_ORIGIN: 'https://edusec-backend.onrender.com',
      PROXY_SECRET: 'worker-secret',
      ASSETS: {
        async fetch(request: Request): Promise<Response> {
          assetCalledWith = new URL(request.url).pathname;
          return new Response('<html>SPA</html>', { status: 200 });
        },
      },
    };

    const req = new Request('https://edusec.sauravdhapola17.workers.dev/incidents/inc-1');
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    assert.equal(assetCalledWith, '/incidents/inc-1');
    assert.equal(await res.text(), '<html>SPA</html>');
  });

  it('forwards collector POST /api/v1/events with X-EduSec-Ingest-Key and injected X-EduSec-Proxy-Secret', async () => {
    let capturedUrl = '';
    let forwardedHeaders = new Headers();

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      forwardedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ id: 'evt-col-1' }), { status: 201 });
    }) as typeof fetch;

    try {
      const env: WorkerEnv = {
        BACKEND_ORIGIN: 'https://edusec-backend.onrender.com',
        PROXY_SECRET: 'worker-secret',
      };
      const req = new Request('https://edusec.sauravdhapola17.workers.dev/api/v1/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-EduSec-Ingest-Key': 'collector-ingest-key-value',
          'X-EduSec-Proxy-Secret': 'spoofed-proxy-secret',
          'X-EduSec-Admin-Key': 'spoofed-admin-key',
        },
        body: JSON.stringify({ id: 'evt-col-1' }),
      });

      const res = await worker.fetch(req, env);
      assert.equal(res.status, 201);
      assert.equal(capturedUrl, 'https://edusec-backend.onrender.com/api/v1/events');
      assert.equal(forwardedHeaders.get('x-edusec-ingest-key'), 'collector-ingest-key-value');
      assert.equal(forwardedHeaders.get('x-edusec-proxy-secret'), 'worker-secret');
      assert.equal(forwardedHeaders.get('x-edusec-admin-key'), null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

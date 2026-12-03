/**
 * EduSec Cloudflare Worker Same-Origin API Proxy (/api/*)
 *
 * Forwards same-origin browser requests on /api/* to the configured backend origin
 * while injecting the server-only X-EduSec-Proxy-Secret credential, stripping untrusted
 * forwarding/identity headers, disabling API caching, and preserving Set-Cookie headers.
 *
 * Non-API requests continue serving static frontend assets via the ASSETS binding.
 */

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  BACKEND_ORIGIN?: string;
  PROXY_SECRET?: string;
  ASSETS?: AssetFetcher;
}

const UNTRUSTED_INCOMING_HEADERS = [
  'x-edusec-proxy-secret',
  'x-edusec-admin-key',
  'x-edusec-api-key',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'forwarded',
  'true-client-ip',
  'cf-connecting-ip',
  'host',
];

function jsonError(status: number, detail: string): Response {
  return new Response(JSON.stringify({ detail }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

function normalizeBackendOrigin(rawOrigin?: string): string | null {
  if (!rawOrigin || !rawOrigin.trim()) {
    return null;
  }
  try {
    const parsed = new URL(rawOrigin.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

export async function handleApiProxyRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const backendOrigin = normalizeBackendOrigin(env.BACKEND_ORIGIN);
  const proxySecret = env.PROXY_SECRET?.trim();

  if (!backendOrigin || !proxySecret) {
    return jsonError(503, 'API proxy backend configuration is unavailable.');
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, backendOrigin);

  // Read Cloudflare's edge client IP before stripping any incoming forwarding headers
  const cfConnectingIp = request.headers.get('cf-connecting-ip')?.trim();

  const forwardedHeaders = new Headers(request.headers);
  for (const headerName of UNTRUSTED_INCOMING_HEADERS) {
    forwardedHeaders.delete(headerName);
  }

  // Inject Worker-only trusted boundary secret and verified edge metadata
  forwardedHeaders.set('X-EduSec-Proxy-Secret', proxySecret);
  if (cfConnectingIp) {
    forwardedHeaders.set('CF-Connecting-IP', cfConnectingIp);
    forwardedHeaders.set('X-Forwarded-For', cfConnectingIp);
  }
  forwardedHeaders.set('X-Forwarded-Proto', incomingUrl.protocol.replace(':', ''));
  forwardedHeaders.set('X-Forwarded-Host', incomingUrl.host);

  const method = request.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers: forwardedHeaders,
    redirect: 'manual',
  };

  if (method !== 'GET' && method !== 'HEAD') {
    init.body = request.body;
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl.toString(), init);
  } catch {
    return jsonError(502, 'Backend service is currently unavailable.');
  }

  // Clone response headers so Set-Cookie headers are preserved untouched and API caching is disabled
  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  responseHeaders.set('Pragma', 'no-cache');
  responseHeaders.set('Expires', '0');

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export async function handleFetch(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);

  if (isApiPath(url.pathname)) {
    return handleApiProxyRequest(request, env);
  }

  if (env.ASSETS) {
    return env.ASSETS.fetch(request);
  }

  return new Response('Static asset hosting is not configured for this local Worker stub.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

const worker = {
  fetch: handleFetch,
};

export default worker;

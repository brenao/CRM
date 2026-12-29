import { type NextRequest, NextResponse } from 'next/server';

/** Política de conteúdo: só roda script desta aplicação, com uma senha nova a cada página. */
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const csp = [
    `default-src 'self'`, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`, `style-src 'self' ${dev ? `'unsafe-inline'` : `'nonce-${nonce}'`}`,
    `img-src 'self' data:`, `font-src 'self'`, `connect-src 'self'${dev ? ' ws:' : ''}`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`,
  ].join('; ');
  const h = new Headers(req.headers);
  h.set('x-nonce', nonce);
  h.set('content-security-policy', csp);
  const r = NextResponse.next({ request: { headers: h } });
  r.headers.set('content-security-policy', csp);
  return r;
}
export const config = { matcher: [{ source: '/((?!api/|_next/static|_next/image|icone.svg|manifest.webmanifest).*)' }] };

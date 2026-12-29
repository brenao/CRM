import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://127.0.0.1:4000';
const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: new URL('../../', import.meta.url).pathname,
  poweredByHeader: false,
  reactStrictMode: true,
  agentRules: false,
  experimental: { proxyTimeout: 120_000 },
  // Tela e API ficam no mesmo endereço, então o cookie de sessão nunca cruza domínios.
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Referrer-Policy', value: 'same-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ],
  }],
};
export default config;

import type { NextConfig } from 'next';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Razorpay Checkout (https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/). */
const razorpay = {
  script: 'https://checkout.razorpay.com',
  frame: 'https://api.razorpay.com https://checkout.razorpay.com',
  connect: 'https://api.razorpay.com https://lumberjack.razorpay.com',
};

/** LiveKit signalling (wss) and its region-discovery HTTPS endpoint, e.g. wss://x.livekit.cloud. */
const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;
const livekit = livekitUrl
  ? (() => {
      const u = new URL(livekitUrl);
      const secure = u.protocol === 'wss:';
      const cloud = u.host.endsWith('.livekit.cloud')
        ? ' wss://*.livekit.cloud https://*.livekit.cloud'
        : '';
      return `${secure ? 'wss' : 'ws'}://${u.host} ${secure ? 'https' : 'http'}://${u.host}${cloud}`;
    })()
  : '';
/** Notifications WebSocket on the API. */
const apiWs = apiUrl.replace(/^http/, 'ws');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      `connect-src 'self' ${apiUrl} ${apiWs} ${razorpay.connect} ${livekit}`.trim(),
      "img-src 'self' data: blob: https://*.razorpay.com",
      // HLS video: hls.js feeds MediaSource via blob: URLs; Safari plays the API URL natively.
      `media-src 'self' blob: ${apiUrl}`,
      "worker-src 'self' blob:",
      `frame-src ${razorpay.frame}`,
      "style-src 'self' 'unsafe-inline'",
      // Next.js inlines bootstrap scripts; dev mode additionally needs eval for HMR.
      `script-src 'self' 'unsafe-inline' ${razorpay.script}${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Lint runs as its own CI step (`pnpm lint`) with the repo's flat config.
  eslint: { ignoreDuringBuilds: true },
  reactStrictMode: true,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;

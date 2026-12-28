import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  turbopack: {
    root: __dirname,
  },
  async headers() {
    return [{
      // This directory contains content-hashed, public decorative artwork only.
      // Keep authentication, case documents and API responses out of this policy.
      source: '/login-artwork/:path*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    }];
  },
  async rewrites() {
    // Public browser requests use the AntLegal origin; this is the private proxy target.
    const backend = (process.env.ANTLEGAL_BACKEND_ORIGIN || 'http://127.0.0.1:8000').replace(/\/$/, '');
    return [
      {
        source: '/api/:path*',
        destination: `${backend}/api/:path*`,
      },
      {
        source: '/media/:path*',
        destination: `${backend}/media/:path*`,
      },
    ];
  },
};

export default nextConfig;

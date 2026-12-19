import type { NextConfig } from "next";

const backendOrigin =
  process.env.BACKEND_INTERNAL_URL?.replace(/\/+$/, "") || "http://backend:8000";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: { proxyTimeout: 300_000, proxyClientMaxBodySize: "64mb" },
  async redirects() {
    return [{ source: "/login", destination: "/", permanent: false }];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
    ];
  },
  devIndicators: false,
};

export default nextConfig;

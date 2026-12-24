import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";
const dev = process.env.NODE_ENV === "development";
/** Free street map without a key. Our own server, or one with the official border, replaces it by its address. */
const MAP_STYLE = process.env.MAP_STYLE ?? "https://tiles.openfreemap.org/styles/liberty";
const MAP = new URL(MAP_STYLE).origin;

const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${MAP}`,
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self' ws: wss: ${MAP} blob: data:`,
  "worker-src 'self' blob:",
  "frame-src https://my.matterport.com https://kuula.co https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  // Browsers obey this only over HTTPS, so it does nothing in development.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=()" },
  {
    key: "Content-Security-Policy",
    value: policy,
  },
];

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  env: { API_DEVELOPMENT: process.env.API_DEVELOPMENT ?? "", MAP_STYLE },
  reactStrictMode: true,
  // Media workers prepare images, so the server never resizes them.
  images: { unoptimized: true },
  rewrites: async () => [{ source: "/v1/:path*", destination: `${API_URL}/v1/:path*` }],
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    { source: "/fonts/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
  ],
  redirects: async () => [
    {
      source: "/",
      has: [{ type: "header", key: "accept-language", value: "hi.*" }],
      destination: "/hi",
      permanent: false,
    },
    { source: "/", destination: "/en", permanent: false },
  ],
};

export default config;

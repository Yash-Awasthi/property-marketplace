import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";
const dev = process.env.NODE_ENV === "development";
// The paid map is on only with both. The browser sees the key, so the supplier limits it to our addresses.
const keyed = Boolean(process.env.MAP_SUPPLIER && process.env.MAP_KEY);
const MAP_SUPPLIER = keyed ? process.env.MAP_SUPPLIER! : "";
const MAP_KEY = keyed ? process.env.MAP_KEY! : "";
const MAP = MAP_SUPPLIER === "mappls" ? " https://*.mappls.com" : "";

// With the shared file store, pages load public files from the edge and send uploads to the store.
const origin = (address?: string) => (address ? ` ${new URL(address).origin}` : "");
const EDGE = origin(process.env.STORE_PUBLIC_URL);
const STORE = origin(process.env.STORE_ENDPOINT);

const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${MAP}`,
  `style-src 'self' 'unsafe-inline'${MAP}`,
  `img-src 'self' data: blob:${MAP}${EDGE}`,
  `media-src 'self' blob:${EDGE}`,
  `font-src 'self'${MAP}`,
  `connect-src 'self' ws: wss:${MAP}${EDGE}${STORE} blob: data:`,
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
  env: { API_DEVELOPMENT: process.env.API_DEVELOPMENT ?? "", MAP_SUPPLIER, MAP_KEY },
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

import type { NextConfig } from "next";
import { PHASE_PRODUCTION_SERVER } from "next/constants";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";
// The paid map is on only with both. The browser sees the key, so the supplier limits it to our addresses.
const keyed = Boolean(process.env.MAP_SUPPLIER && process.env.MAP_KEY);
const MAP_SUPPLIER = keyed ? process.env.MAP_SUPPLIER! : "";
const MAP_KEY = keyed ? process.env.MAP_KEY! : "";

// With the shared file store, pages load public files from the edge and send uploads to the store.
const origin = (address?: string) => (address ? new URL(address).origin : "");
const STORE_PUBLIC_ORIGIN = origin(process.env.STORE_PUBLIC_URL);
const STORE_ORIGIN = origin(process.env.STORE_ENDPOINT);

// The page policy has a new number for each page: proxy.ts.
const securityHeaders = [
  // Browsers obey this only over HTTPS, so it does nothing in development.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=()" },
];

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  env: {
    API_DEVELOPMENT: process.env.API_DEVELOPMENT ?? "",
    MAP_SUPPLIER,
    MAP_KEY,
    STORE_PUBLIC_ORIGIN,
    STORE_ORIGIN,
    // Says in a report of a fault which build it came from.
    BUILD: process.env.BUILD_ID || new Date().toISOString().slice(0, 16),
  },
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

/** A real site must not start as localhost under the working name. Building needs neither. */
export default function load(phase: string): NextConfig {
  const missing = ["SITE_URL", "SITE_NAME"].filter((name) => !process.env[name]);
  if (phase === PHASE_PRODUCTION_SERVER && process.env.NODE_ENV === "production" && missing.length) {
    throw new Error(`Set ${missing.join(" and ")} before the website starts`);
  }
  return config;
}

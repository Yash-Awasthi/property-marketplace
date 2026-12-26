import { fileURLToPath } from "node:url";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { env } = process;
const origin = (address) => (address ? new URL(address).origin : "");
const keyed = env.MAP_SUPPLIER && env.MAP_KEY;
// Fixed at build for the server and the browser, as next.config.ts does.
const given = {
  BUILD: env.BUILD_ID || new Date().toISOString().slice(0, 16),
  API_DEVELOPMENT: env.API_DEVELOPMENT ?? "",
  MAP_SUPPLIER: keyed ? env.MAP_SUPPLIER : "",
  MAP_KEY: keyed ? env.MAP_KEY : "",
  STORE_PUBLIC_ORIGIN: origin(env.STORE_PUBLIC_URL),
  STORE_ORIGIN: origin(env.STORE_ENDPOINT),
};
const define = Object.fromEntries(
  Object.entries(given).map(([name, value]) => [`process.env.${name}`, JSON.stringify(value)]),
);

export default defineConfig({
  output: "server",
  trailingSlash: "never",
  adapter: node({ mode: "standalone" }),
  integrations: [react()],
  publicDir: "../web/public",
  session: false,
  // Only the hashes of Astro's own scripts and styles are used: src/middleware.ts puts them in the page policy.
  security: { csp: true },
  vite: {
    server: { proxy: { "/v1": { target: env.API_URL ?? "http://127.0.0.1:4320", ws: true } } },
    define,
    // The rest of process.env is empty in the browser, as Next.js has it.
    environments: { client: { define: { "process.env": "({})", ...define } } },
    resolve: {
      alias: [
        { find: "@/lib/server-api", replacement: here("./src/server-api.ts") },
        { find: /^~\//, replacement: here("./src/") },
        { find: "next/server", replacement: here("./src/next/server.ts") },
        { find: "next/dynamic", replacement: here("./src/next/dynamic.tsx") },
        { find: "next/navigation", replacement: here("./src/next/navigation.ts") },
        { find: /^@\//, replacement: here("../web/") },
      ],
    },
  },
});

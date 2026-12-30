import { fileURLToPath } from "node:url";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { checkLegalTexts } from "./lib/legal-texts.ts";
import { offlineMapFiles } from "./lib/offline-map-files.ts";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { env } = process;
const origin = (address) => (address ? new URL(address).origin : "");
/** React as Astro has it, with our way to start a part. */
function parts() {
  const integration = react();
  const setup = integration.hooks["astro:config:setup"];
  integration.hooks["astro:config:setup"] = (options) =>
    setup({
      ...options,
      addRenderer: (renderer) => options.addRenderer({ ...renderer, clientEntrypoint: here("./src/start-part.ts") }),
    });
  return integration;
}
const keyed = env.MAP_SUPPLIER && env.MAP_KEY;
// The paid map is on only with both. The browser sees the key, so the supplier limits it to our addresses.
// With the shared file store, pages load public files from the edge and send uploads to the store.
// Fixed at build for the server and the browser.
const given = {
  // Says in a report of a fault which build it came from.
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
  devToolbar: { enabled: false },
  trailingSlash: "never",
  adapter: node({ mode: "standalone" }),
  integrations: [
    parts(),
    {
      name: "wanted",
      hooks: {
        "astro:config:setup": ({ addClientDirective }) =>
          addClientDirective({ name: "wanted", entrypoint: here("./src/wanted.ts") }),
      },
    },
    { name: "legal-texts", hooks: { "astro:build:start": () => checkLegalTexts() } },
  ],
  session: false,
  // Only the hashes of Astro's own scripts and styles are used: src/middleware.ts puts them in the page policy.
  security: { csp: true },
  vite: {
    plugins: [offlineMapFiles],
    server: { proxy: { "/v1": { target: env.API_URL ?? "http://127.0.0.1:4320", ws: true } } },
    define,
    // The rest of process.env is empty in the browser.
    environments: { client: { define: { "process.env": "({})", ...define } } },
    resolve: {
      alias: [
        { find: /^~\//, replacement: here("./src/") },
        { find: /^@\//, replacement: here("./") },
      ],
    },
  },
});

import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress } from "node:zlib";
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

/** Which file each script asks for, and where each source went, for lib/send-page.ts. */
const partsList = {
  name: "parts-list",
  apply: "build",
  generateBundle(_, bundle) {
    if (this.environment.name !== "client") return;
    const file = (name) => name.replace(/^_astro\//, "");
    const chunks = Object.values(bundle).filter(({ type }) => type === "chunk");
    const source = ({ facadeModuleId }) => relative(here("."), facadeModuleId).replaceAll("\\", "/");
    // The worker and the styles of the map, which no script imports.
    const beside = Object.values(bundle).filter(
      ({ type, originalFileNames }) => type === "asset" && /maplibre-gl[^/]*$/.test(originalFileNames?.[0] ?? ""),
    );
    const list = {
      needs: Object.fromEntries(chunks.map((chunk) => [file(chunk.fileName), chunk.imports.map(file)])),
      source: Object.fromEntries([
        ...chunks
          .filter(({ facadeModuleId }) => facadeModuleId)
          .map((chunk) => [source(chunk), [file(chunk.fileName)]]),
        ...beside.map(({ originalFileNames, fileName }) => [basename(originalFileNames[0]), [file(fileName)]]),
      ]),
    };
    this.emitFile({ type: "asset", fileName: "_astro/parts.json", source: JSON.stringify(list) });
  },
};

/** Files are packed once, as small as it goes, and not for each visitor. */
async function pack(folder) {
  // Only the server reads the list, so it does not stay among the files for everybody.
  await rename(join(folder, "_astro/parts.json"), join(folder, "../parts.json"));
  const names = await readdir(folder, { recursive: true });
  await Promise.all(
    names
      .filter((name) => /\.(js|mjs|css|svg|json|html|wasm)$/.test(name))
      .map(async (name) => {
        const path = join(folder, name);
        await writeFile(`${path}.br`, await promisify(brotliCompress)(await readFile(path)));
      }),
  );
}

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
    { name: "pack", hooks: { "astro:build:done": ({ dir }) => pack(fileURLToPath(dir)) } },
  ],
  session: false,
  // Only the hashes of Astro's own scripts and styles are used: src/middleware.ts puts them in the page policy.
  security: { csp: true },
  // No page is written in Markdown, and its colours for code would need inline styles.
  markdown: { syntaxHighlight: false },
  vite: {
    // The viewer of 3D models is one file of 1,024 kB, loaded only by who opens a model. page-size.spec.ts holds the pages.
    build: { chunkSizeWarningLimit: 1100 },
    plugins: [offlineMapFiles, partsList],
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

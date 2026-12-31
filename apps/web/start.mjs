/** Runs the built website. */

import { createReadStream, globSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "node:net";
import { extname, join } from "node:path";

const { env } = process;
// React answers a third slower without it.
env.NODE_ENV ||= "production";
// A real site must not start as localhost under the working name. Building needs neither.
const missing = ["SITE_URL", "SITE_NAME"].filter((name) => !env[name]);
if (env.NODE_ENV === "production" && missing.length) {
  throw new Error(`Set ${missing.join(" and ")} before the website starts`);
}
const api = new URL(env.API_URL ?? "http://127.0.0.1:4320");

const HEADERS = {
  // Browsers obey this only over HTTPS, so it does nothing in development.
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(self), payment=()",
  // A page of another site that opened ours gets no hold of it.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
};
/** Other sites, as a search for pictures, may show our pictures and nothing else. The API says so for its own. */
const FOR_OTHERS = /^\/(photos|icons|icon\.svg|share-picture|v1)(?![\w-])/;

env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import("./dist/server/entry.mjs");
// Only `pnpm demo` names this address. A real site has its map from Caddy.
const LOCAL_MAP = "/offline-map";
const maps = env.MAP_KEY === LOCAL_MAP ? await import("./lib/offline-map-files.ts") : undefined;
const TYPES = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};
const FILES = join(import.meta.dirname, "dist/client");
/** Packed by the build (astro.config.mjs). Only names found here are ever opened. */
const packed = new Map(
  globSync("{_astro,icons}/**/*.br", { cwd: FILES }).map((name) => [
    `/${name.replaceAll("\\", "/").slice(0, -3)}`,
    { path: join(FILES, name), size: statSync(join(FILES, name)).size },
  ]),
);
const FOR_GOOD = "public, max-age=31536000, immutable";
/** These keep their names when they change, so a browser asks again after a day. */
const FOR_A_DAY = "public, max-age=86400, stale-while-revalidate=604800";

/** True when the file went out. */
function sendPacked(request, response) {
  const name = request.url?.split("?")[0] ?? "";
  const type = TYPES[extname(name)];
  const file = type && packed.get(name);
  if (!file || request.method !== "GET" || !/\bbr\b/.test(request.headers["accept-encoding"] ?? "")) return false;
  response.writeHead(200, {
    "Content-Type": type,
    "Content-Encoding": "br",
    "Content-Length": file.size,
    "Cache-Control": name.startsWith("/_astro/") ? FOR_GOOD : FOR_A_DAY,
    Vary: "Accept-Encoding",
  });
  createReadStream(file.path).pipe(response);
  return true;
}

const server = createServer((request, response) => {
  for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
  if (!FOR_OTHERS.test(request.url ?? "")) response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (maps && request.url?.startsWith(`${LOCAL_MAP}/`)) {
    request.url = request.url.slice(LOCAL_MAP.length);
    maps.sendMapFile(request, response);
    return;
  }
  if (sendPacked(request, response)) return;
  if (request.url?.startsWith("/fonts/")) response.setHeader("Cache-Control", FOR_GOOD);
  if (/^\/(photos|icons)\//.test(request.url ?? "")) response.setHeader("Cache-Control", FOR_A_DAY);
  handler(request, response);
});

// Without Caddy in front, as in the browser tests, live messages pass through here.
server.on("upgrade", (request, socket, head) => {
  if (!request.url?.startsWith("/v1/")) return socket.destroy();
  const on = connect(Number(api.port || 80), api.hostname, () => {
    const lines = request.rawHeaders.map((text, index) => (index % 2 ? `${text}\r\n` : `${text}: `));
    on.write(`GET ${request.url} HTTP/1.1\r\n${lines.join("")}\r\n`);
    on.write(head);
    on.pipe(socket).pipe(on);
  });
  const end = () => {
    on.destroy();
    socket.destroy();
  };
  for (const side of [on, socket]) side.on("error", end).on("close", end);
});

const port = Number(env.PORT || 4311);
server.listen(port, env.HOST, () => console.log(`Website ready on port ${port}`));
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit());
    server.closeIdleConnections();
    setTimeout(() => process.exit(), 5000).unref();
  });
}

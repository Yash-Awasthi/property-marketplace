/** Runs the built website. */
import { createServer } from "node:http";
import { connect } from "node:net";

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
};

env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import("./dist/server/entry.mjs");
// Only `pnpm demo` names this address. A real site has its map from Caddy.
const LOCAL_MAP = "/offline-map";
const maps = env.MAP_KEY === LOCAL_MAP ? await import("./lib/offline-map-files.ts") : undefined;
const server = createServer((request, response) => {
  for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
  if (maps && request.url?.startsWith(`${LOCAL_MAP}/`)) {
    request.url = request.url.slice(LOCAL_MAP.length);
    maps.sendMapFile(request, response);
    return;
  }
  if (request.url?.startsWith("/fonts/")) response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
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

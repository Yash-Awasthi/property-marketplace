import { createReadStream, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

const FOLDER = resolve(fileURLToPath(new URL("../../../.data/map", import.meta.url)));

/** Letters and borders, packed once. They are few, and Caddy packs them on a real site. */
const packed = new Map<string, Buffer>();
function packOf(path: string, name: string) {
  const found = packed.get(name);
  if (found) return found;
  const made = brotliCompressSync(readFileSync(path), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
  packed.set(name, made);
  return made;
}

/** Gives out a file of the offline map, whole or in part. The address is the one inside the folder. */
export function sendMapFile(request: IncomingMessage, reply: ServerResponse, folder = FOLDER) {
  const path = join(folder, decodeURIComponent((request.url ?? "").split("?")[0]!));
  const size = path.startsWith(folder + sep) ? statSync(path, { throwIfNoEntry: false }) : undefined;
  if (!size?.isFile()) {
    reply.statusCode = 404;
    reply.end();
    return;
  }
  const name = `"${size.size.toString(36)}-${size.mtimeMs.toString(36)}"`;
  reply.setHeader("etag", name);
  reply.setHeader("cache-control", "public, max-age=86400");
  if (
    request.method === "GET" &&
    /\.(pbf|json)$/.test(path) &&
    /\bbr\b/.test(`${request.headers["accept-encoding"]}`)
  ) {
    const body = packOf(path, path + name);
    reply.setHeader("content-type", path.endsWith(".json") ? "application/json" : "application/x-protobuf");
    reply.setHeader("content-encoding", "br");
    reply.setHeader("vary", "accept-encoding");
    reply.setHeader("content-length", body.length);
    reply.end(body);
    return;
  }
  const part = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
  const start = part ? Number(part[1]) : 0;
  const end = Math.min(part?.[2] ? Number(part[2]) : size.size - 1, size.size - 1);
  if (start > end) {
    reply.statusCode = 416;
    reply.end();
    return;
  }
  reply.statusCode = part ? 206 : 200;
  reply.setHeader("accept-ranges", "bytes");
  reply.setHeader("content-length", end - start + 1);
  if (part) reply.setHeader("content-range", `bytes ${start}-${end}/${size.size}`);
  if (path.endsWith(".json")) reply.setHeader("content-type", "application/json");
  if (path.endsWith(".png")) reply.setHeader("content-type", "image/png");
  if (request.method === "HEAD") reply.end();
  else createReadStream(path, { start, end }).pipe(reply);
}

/** For development. `pnpm demo` has the same files from start.mjs. */
export const offlineMapFiles = {
  name: "offline-map-files",
  apply: "serve" as const,
  configureServer(server: {
    middlewares: { use: (at: string, run: (request: IncomingMessage, reply: ServerResponse) => void) => void };
  }) {
    server.middlewares.use("/offline-map", (request, reply) => sendMapFile(request, reply));
  },
};

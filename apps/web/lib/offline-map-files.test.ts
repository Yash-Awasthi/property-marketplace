import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { sendMapFile } from "./offline-map-files";

let home: string;
let server: Server;
beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "map-files-"));
  mkdirSync(join(home, "map"));
  writeFileSync(join(home, "map", "a.pmtiles"), "0123456789");
  writeFileSync(join(home, "map", "0-255.pbf"), "letters".repeat(50));
  writeFileSync(join(home, "secret"), "no");
  server = createServer((asked, reply) => sendMapFile(asked, reply, join(home, "map")));
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
});
afterAll(async () => {
  await new Promise((done) => {
    server.close(done);
  });
  rmSync(home, { recursive: true, force: true });
});

// Not fetch, which tidies ".." out of an address before it is sent.
const ask = (path: string, range?: string, method = "GET") =>
  new Promise<{ status?: number; text: string; range?: string; length?: string }>((done, fail) => {
    const { port } = server.address() as AddressInfo;
    request({ port, host: "127.0.0.1", path, method, agent: false, headers: range ? { range } : {} }, (reply) => {
      let text = "";
      reply.on("data", (piece) => {
        text += piece;
      });
      reply.on("end", () =>
        done({
          status: reply.statusCode,
          text,
          range: reply.headers["content-range"],
          length: reply.headers["content-length"],
        }),
      );
    })
      .on("error", fail)
      .end();
  });

test("a file is given whole or in part", async () => {
  expect(await ask("/a.pmtiles")).toMatchObject({ status: 200, text: "0123456789" });
  expect(await ask("/a.pmtiles?v=1", "bytes=2-4")).toMatchObject({ status: 206, text: "234", range: "bytes 2-4/10" });
  expect(await ask("/a.pmtiles", "bytes=8-99")).toMatchObject({ status: 206, text: "89", range: "bytes 8-9/10" });
  expect(await ask("/a.pmtiles", "bytes=10-")).toMatchObject({ status: 416 });
});

test("a question for the head has the size and no content", async () => {
  expect(await ask("/a.pmtiles", undefined, "HEAD")).toMatchObject({ status: 200, text: "", length: "10" });
});

test("letters are packed, and every file is named by its content for the next time", async () => {
  const { port } = server.address() as AddressInfo;
  const letters = await fetch(`http://127.0.0.1:${port}/0-255.pbf`, { headers: { "accept-encoding": "br" } });
  expect(letters.headers.get("content-encoding")).toBe("br");
  expect(Number(letters.headers.get("content-length"))).toBeLessThan(350);
  expect(await letters.text()).toBe("letters".repeat(50));
  const plain = await fetch(`http://127.0.0.1:${port}/0-255.pbf`, { headers: { "accept-encoding": "identity" } });
  expect(plain.headers.get("content-encoding")).toBe(null);
  const map = await fetch(`http://127.0.0.1:${port}/a.pmtiles`, { headers: { range: "bytes=0-3" } });
  expect(map.headers.get("cache-control")).toBe("public, max-age=86400");
  expect(map.headers.get("etag")).toMatch(/^"[\w.-]+"$/);
  expect(map.headers.get("etag")).not.toBe(letters.headers.get("etag"));
});

test("nothing is given that is missing, a folder or outside the folder", async () => {
  for (const path of ["/b.pmtiles", "/", "/../secret", "/..%2fsecret", "/%2e%2e/secret"])
    expect(await ask(path), path).toMatchObject({ status: 404 });
});

/** A very small S3-compatible store in memory, path style only. It does not check signatures. */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { buffer } from "node:stream/consumers";

export interface Stored {
  body: Buffer;
  at: Date;
}
interface Upload {
  bucket: string;
  key: string;
  at: Date;
  parts: Map<number, Buffer>;
}

export const BUCKETS = {
  open: { bucket: "site-public", keyId: "public-id", secret: "public-secret" },
  closed: { bucket: "site-private", keyId: "private-id", secret: "private-secret" },
};

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const plain = (text: string) =>
  text.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const tag = (name: string, value: string | number) => `<${name}>${escaped(String(value))}</${name}>`;
const etag = (body: Buffer) => `"${createHash("md5").update(body).digest("hex")}"`;

export async function fakeStore() {
  const buckets = new Map(Object.values(BUCKETS).map(({ bucket }) => [bucket, new Map<string, Stored>()]));
  const uploads = new Map<string, Upload>();
  const state = { down: false, pageSize: 1000 };

  const keyOf = (request: IncomingMessage, url: URL) =>
    /Credential=([^/]+)\//.exec(request.headers.authorization ?? "")?.[1] ??
    url.searchParams.get("X-Amz-Credential")?.split("/")[0];

  const server = createServer(async (request, response) => {
    if (state.down) return void request.socket.destroy();
    const url = new URL(request.url!, "http://store");
    const [, bucket = "", ...rest] = url.pathname.split("/").map(decodeURIComponent);
    const key = rest.join("/");
    const query = url.searchParams;
    const objects = buckets.get(bucket);
    const body = await buffer(request);
    response.setHeader("access-control-allow-origin", "*");
    const answer = (status: number, content: Buffer | string = "", headers: Record<string, string | number> = {}) => {
      response.writeHead(status, { "content-length": Buffer.byteLength(content), ...headers });
      response.end(request.method === "HEAD" ? undefined : content);
    };
    const xml = (name: string, content: string, status = 200) =>
      answer(status, `<?xml version="1.0"?><${name}>${content}</${name}>`, { "content-type": "application/xml" });
    const none = (code: string) => xml("Error", tag("Code", code) + tag("Message", code), 404);

    const owner = Object.values(BUCKETS).find((one) => one.bucket === bucket);
    if (!objects || keyOf(request, url) !== owner?.keyId) return xml("Error", tag("Code", "AccessDenied"), 403);
    const id = query.get("uploadId") ?? "";
    const upload = uploads.get(id);

    if (request.method === "GET" && !key && query.has("uploads")) {
      const after = query.get("key-marker") ?? "";
      const all = [...uploads]
        .filter(([, one]) => one.bucket === bucket && one.key.startsWith(query.get("prefix") ?? "") && one.key > after)
        .sort(([, a], [, b]) => (a.key < b.key ? -1 : 1));
      const found = all.slice(0, state.pageSize);
      const last = all.length > found.length ? found.at(-1) : undefined;
      return xml(
        "ListMultipartUploadsResult",
        found
          .map(([uploadId, one]) =>
            [tag("Key", one.key), tag("UploadId", uploadId), tag("Initiated", one.at.toISOString())].join(""),
          )
          .map((one) => `<Upload>${one}</Upload>`)
          .join("") +
          tag("IsTruncated", String(Boolean(last))) +
          (last ? tag("NextKeyMarker", last[1].key) + tag("NextUploadIdMarker", last[0]) : ""),
      );
    }
    if (request.method === "GET" && !key) {
      const after = query.get("continuation-token") ?? "";
      const names = [...objects.keys()].filter((name) => name.startsWith(query.get("prefix") ?? "") && name > after);
      names.sort();
      const page = names.slice(0, state.pageSize);
      const more = names.length > page.length;
      return xml(
        "ListBucketResult",
        page
          .map((name) => {
            const item = objects.get(name)!;
            return `<Contents>${tag("Key", name)}${tag("Size", item.body.length)}${tag("LastModified", item.at.toISOString())}</Contents>`;
          })
          .join("") +
          tag("IsTruncated", String(more)) +
          (more ? tag("NextContinuationToken", page.at(-1)!) : ""),
      );
    }
    if (request.method === "POST" && query.has("uploads")) {
      const uploadId = randomUUID();
      uploads.set(uploadId, { bucket, key, at: new Date(), parts: new Map() });
      return xml("InitiateMultipartUploadResult", tag("Bucket", bucket) + tag("Key", key) + tag("UploadId", uploadId));
    }
    if (id && !upload) return none("NoSuchUpload");
    if (upload && request.method === "PUT") {
      upload.parts.set(Number(query.get("partNumber")), body);
      return answer(200, "", { etag: etag(body) });
    }
    if (upload && request.method === "GET") {
      return xml(
        "ListPartsResult",
        [...upload.parts]
          .sort(([a], [b]) => a - b)
          .map(
            ([number, part]) =>
              `<Part>${tag("PartNumber", number)}${tag("ETag", etag(part))}${tag("Size", part.length)}</Part>`,
          )
          .join("") + tag("IsTruncated", "false"),
      );
    }
    if (upload && request.method === "POST") {
      const numbers = [...plain(body.toString()).matchAll(/<PartNumber>(\d+)</g)].map(([, number]) => Number(number));
      objects.set(key, { body: Buffer.concat(numbers.map((number) => upload.parts.get(number)!)), at: new Date() });
      uploads.delete(id);
      return xml("CompleteMultipartUploadResult", tag("Key", key));
    }
    if (upload && request.method === "DELETE") {
      uploads.delete(id);
      return answer(204);
    }
    if (request.method === "PUT") {
      const source = request.headers["x-amz-copy-source"];
      if (typeof source === "string") {
        const [from = "", ...names] = source.replace(/^\//, "").split("/").map(decodeURIComponent);
        const found = buckets.get(from)?.get(names.join("/"));
        if (!found || from !== bucket) return none("NoSuchKey");
        objects.set(key, { body: found.body, at: new Date() });
        return xml("CopyObjectResult", tag("ETag", etag(found.body)));
      }
      objects.set(key, { body, at: new Date() });
      return answer(200, "", { etag: etag(body) });
    }
    if (request.method === "DELETE") {
      objects.delete(key);
      return answer(204);
    }
    const found = objects.get(key);
    if (!found) return none("NoSuchKey");
    const headers = { "last-modified": found.at.toUTCString(), etag: etag(found.body) };
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
    if (!range) return answer(200, found.body, headers);
    const part = found.body.subarray(Number(range[1]), range[2] ? Number(range[2]) + 1 : undefined);
    return answer(206, part, headers);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };

  return {
    state,
    uploads,
    open: buckets.get(BUCKETS.open.bucket)!,
    closed: buckets.get(BUCKETS.closed.bucket)!,
    settings: { endpoint: `http://127.0.0.1:${port}`, region: "ap-south-1", ...BUCKETS },
    /** As if everything had been stored this long ago. */
    age(milliseconds: number) {
      const at = new Date(Date.now() - milliseconds);
      for (const objects of buckets.values()) for (const item of objects.values()) item.at = at;
      for (const upload of uploads.values()) upload.at = at;
    },
    stop: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

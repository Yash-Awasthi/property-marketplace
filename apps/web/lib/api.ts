/** A refusal from the server, or no answer at all. The message is already in the reader's language. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields: Record<string, string>;
  readonly extra: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.message ?? ""));
    this.status = status;
    this.code = String(body.code ?? "OFFLINE");
    this.fields = (body.fields as Record<string, string> | undefined) ?? {};
    this.extra = body;
  }
}

const OFFLINE = {
  en: "There is no connection. What you typed is still here. Try again.",
  hi: "कनेक्शन नहीं है। आपका लिखा हुआ सुरक्षित है। फिर कोशिश करें।",
};
const language = () => (document.documentElement.lang === "hi" ? "hi" : "en");

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Options {
  method?: Method;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Calls the server. A change that got no answer is tried again with the same
 * key, so it is never done twice.
 */
export async function api<T = unknown>(
  path: string,
  { method = "GET", body, headers, signal }: Options = {},
): Promise<T> {
  const change = method !== "GET";
  const raw = body instanceof Blob;
  const request: RequestInit = {
    method,
    signal,
    headers: {
      "accept-language": language(),
      ...(change && { "idempotency-key": crypto.randomUUID() }),
      ...(raw
        ? { "content-type": "application/octet-stream" }
        : body !== undefined && { "content-type": "application/json" }),
      ...headers,
    },
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
  };
  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, attempt * 700));
    try {
      response = await fetch(`/v1${path}`, request);
      if (![502, 503, 504].includes(response.status)) break;
    } catch (error) {
      if (signal?.aborted) throw error;
      response = undefined;
    }
  }
  if (!response) throw new ApiError(0, { code: "OFFLINE", message: OFFLINE[language()] });
  if (response.status === 204) return undefined as T;
  const json = await response.json().catch((error) => {
    // A cancelled or cut-off answer must never pass as an empty one.
    if (signal?.aborted) throw error;
    return null;
  });
  if (!response.ok || json === null) {
    // The website's own server answers without a code when it cannot reach the API.
    throw new ApiError(response.status, json?.code ? json : { code: "OFFLINE", message: OFFLINE[language()] });
  }
  return json as T;
}

/** True when this browser has a session cookie. The server still decides what it allows. */
export const looksSignedIn = () => document.cookie.split("; ").includes("signed_in=1");

const CHUNK = 4 * 2 ** 20;

/** Sends a file in parts and continues from the last saved byte after a dropped connection. */
export async function upload(
  table: "media" | "document",
  id: string,
  file: Blob,
  progress: (share: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const path = `/uploads/${table}/${id}`;
  let { offset } = await api<{ offset: number }>(path, { signal });
  for (let failures = 0; offset < file.size; ) {
    progress(offset / file.size);
    try {
      const part = file.slice(offset, offset + CHUNK);
      ({ offset } = await api<{ offset: number }>(path, {
        method: "PATCH",
        body: part,
        headers: { "upload-offset": String(offset) },
        signal,
      }));
      failures = 0;
    } catch (error) {
      if (signal?.aborted || !(error instanceof ApiError)) throw error;
      if (error.code === "UPLOAD_OFFSET") {
        ({ offset } = await api<{ offset: number }>(path, { signal }));
        continue;
      }
      if (error.code !== "OFFLINE" || ++failures > 20) throw error;
      await new Promise((done) => setTimeout(done, Math.min(30_000, 1000 * 2 ** failures)));
      ({ offset } = await api<{ offset: number }>(path, { signal }).catch(() => ({ offset })));
    }
  }
  progress(1);
  await api(`${path}/complete`, { method: "POST", signal });
}

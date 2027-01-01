import { type FieldProblem, fieldText } from "./field-text";
import { somethingChanged } from "./kept-answers";

/** Old browsers, and pages without HTTPS, cannot make a random id, and every change needs one. */
if (typeof window !== "undefined" && typeof crypto.randomUUID !== "function") {
  crypto.randomUUID = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

const language = () => (typeof document !== "undefined" && document.documentElement.lang === "hi" ? "hi" : "en");

/** The text beside each field in the page's language. */
function fieldsOf(body: Record<string, unknown>): Record<string, string> {
  const english = (body.fields as Record<string, string> | undefined) ?? {};
  const problems = body.problems as Record<string, FieldProblem> | undefined;
  if (!problems) return english;
  const lang = language();
  return Object.fromEntries(
    Object.entries(problems).map(([name, problem]) => [
      name,
      // "wrong" is also what a field without a code of its own gets, and then the English text says more.
      lang === "en" && problem.code === "wrong" && english[name] ? english[name] : fieldText(lang, problem),
    ]),
  );
}

/** A refusal from the server, or no answer at all. The message is already in the reader's language. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields: Record<string, string>;
  readonly extra: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.message === "string" ? body.message : "");
    this.status = status;
    this.code = typeof body.code === "string" ? body.code : "OFFLINE";
    this.fields = fieldsOf(body);
    this.extra = body;
  }
}

const OFFLINE = {
  en: "There is no connection. What you typed is still here. Try again.",
  hi: "कनेक्शन नहीं है। आपका लिखा हुआ सुरक्षित है। फिर कोशिश करें।",
};

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Options {
  method?: Method;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Hears how many bytes of a file have gone. */
  gone?: (bytes: number) => void;
}

let freshCheck: (() => Promise<boolean>) | undefined;
/** The forms say how to ask a person to confirm that it is them. True means they did. */
export const onFreshCheck = (ask: () => Promise<boolean>) => {
  freshCheck = ask;
};

interface Task {
  salt: string;
  bits: number;
  signature: string;
  ends: string | number;
}

const SLICE = 1000;

function zeroBits(hash: Uint8Array): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte) return bits + Math.clz32(byte) - 24;
    bits += 8;
  }
  return bits;
}

/** Proof of work. It rests between slices so that the page stays usable. */
async function solve({ salt, bits, signature, ends }: Task, signal?: AbortSignal): Promise<string | undefined> {
  const text = new TextEncoder();
  for (let from = 0; from < 2 ** 26; from += SLICE) {
    signal?.throwIfAborted();
    const hashes = await Promise.all(
      Array.from({ length: SLICE }, (_, at) => crypto.subtle.digest("SHA-256", text.encode(`${salt}:${from + at}`))),
    );
    const found = hashes.findIndex((hash) => zeroBits(new Uint8Array(hash)) >= bits);
    if (found >= 0) return `${salt}.${from + found}.${ends}.${signature}`;
    await new Promise((done) => setTimeout(done));
  }
  return undefined;
}

async function send<T>(
  path: string,
  request: RequestInit,
  signal?: AbortSignal,
  gone?: (bytes: number) => void,
): Promise<T> {
  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, attempt * 700));
    try {
      const address = `/v1${path}`;
      response = await (gone ? (await import("./carry")).carry(address, request, gone) : fetch(address, request));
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

/** What is switched on is asked on every page by several parts of it, which share one answer. */
const SHARED = "/features";
const SHARED_FOR = 5 * 60_000;
let shared: { until: number; answer: Promise<unknown> } | undefined;
/** After a change of a switch the browser's own copy is passed over too. */
let changed = false;

/**
 * Calls the server. A change that got no answer is tried again with the same
 * key, so it is never done twice. A small task or a fresh check is done here,
 * and the same request is then sent again.
 */
export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  if (path.startsWith("/staff/features/")) {
    shared = undefined;
    changed = true;
  }
  if (path !== SHARED || (options.method ?? "GET") !== "GET") return call<T>(path, options);
  if (!shared || shared.until < Date.now()) {
    // One caller that leaves must not take the answer from the others, so it has no signal.
    const answer = call<T>(path, {}, changed ? "reload" : undefined);
    changed = false;
    const kept = { until: Date.now() + SHARED_FOR, answer };
    shared = kept;
    answer.catch(() => {
      if (shared === kept) shared = undefined;
    });
  }
  return shared.answer as Promise<T>;
}

async function call<T>(
  path: string,
  { method = "GET", body, headers, signal, gone }: Options,
  cache?: RequestCache,
): Promise<T> {
  const change = method !== "GET";
  const raw = body instanceof Blob;
  const sent: Record<string, string> = {
    "accept-language": language(),
    ...(change && { "idempotency-key": crypto.randomUUID() }),
    ...(raw
      ? { "content-type": "application/octet-stream" }
      : body !== undefined && { "content-type": "application/json" }),
    ...headers,
  };
  const request: RequestInit = {
    method,
    signal,
    cache,
    headers: sent,
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
  };
  let solved = false;
  let asked = false;
  for (;;) {
    try {
      const answer = await send<T>(path, request, signal, gone);
      if (change) somethingChanged(path);
      return answer;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === "SMALL_TASK" && !solved) {
        solved = true;
        const answer = await solve(error.extra.task as Task, signal);
        if (answer) {
          sent["small-task"] = answer;
          continue;
        }
      }
      if (error.code === "FRESH_CHECK" && !asked && !path.startsWith("/auth/fresh")) {
        asked = true;
        if (await freshCheck?.()) {
          signal?.throwIfAborted();
          solved = false;
          continue;
        }
      }
      throw error;
    }
  }
}

export { looksSignedIn } from "./signed-in";

const CHUNK = 4 * 2 ** 20;

/** Where an upload stands. With the shared file store it also says where the next part goes. */
interface Upload {
  offset: number;
  direct?: { url: string; length: number };
}

const pause = (failures: number) => new Promise((done) => setTimeout(done, Math.min(30_000, 1000 * 2 ** failures)));

/** Bytes to a signed address of the file store. No cookie goes with them. */
async function sendPart(
  url: string,
  part: Blob,
  signal: AbortSignal | undefined,
  gone: (bytes: number) => void,
): Promise<void> {
  const response = await import("./carry")
    .then(({ carry }) => carry(url, { method: "PUT", body: part, signal }, gone))
    .catch((error) => {
      if (signal?.aborted) throw error;
      return undefined;
    });
  if (!response?.ok) throw new ApiError(0, { code: "OFFLINE", message: OFFLINE[language()] });
}

/**
 * Sends a file in parts and continues from the last saved byte after a dropped connection. A part goes
 * to the server, or straight to the file store when the server names an address for it.
 */
export async function upload(
  table: "media" | "document" | "import",
  id: string,
  file: Blob,
  progress: (share: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const path = `/uploads/${table}/${id}`;
  let state = await api<Upload>(path, { signal });
  for (let failures = 0; state.offset < file.size; ) {
    const { offset, direct } = state;
    progress(offset / file.size);
    // The end is said only when the server has all of it.
    const gone = (bytes: number) => progress(Math.min(0.99, (offset + bytes) / file.size));
    try {
      if (direct) await sendPart(direct.url, file.slice(offset, offset + direct.length), signal, gone);
      state = await api<Upload>(path, {
        method: "PATCH",
        body: direct ? undefined : file.slice(offset, offset + CHUNK),
        headers: { "upload-offset": String(offset) },
        signal,
        gone: direct ? undefined : gone,
      });
      failures = 0;
    } catch (error) {
      if (signal?.aborted || !(error instanceof ApiError)) throw error;
      if (error.code === "UPLOAD_OFFSET") {
        state = await api<Upload>(path, { signal });
        continue;
      }
      const again = error.code === "OFFLINE" || (direct && error.code === "TRY_LATER");
      if (!again || ++failures > 20) throw error;
      await pause(failures);
      // A new look also gives a new address when the old one has ended.
      state = await api<Upload>(path, { signal }).catch(() => state);
    }
  }
  progress(1);
  await api(`${path}/complete`, { method: "POST", signal });
}

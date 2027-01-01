import type { APIRoute } from "astro";

/**
 * Browsers say here what the page policy refused. Only the rule, the kind of page and the origin of
 * what was refused are written, never an address with an id, the visitor or a piece of the script.
 */
const MOST_KINDS = 200;
const MOST_BYTES = 20_000;
const HOUR = 3_600_000;
const seen = new Map<string, { count: number; until: number }>();

const kindOfPage = (address: unknown) => {
  const parts = URL.canParse(String(address)) ? new URL(String(address)).pathname.split("/").slice(1, 3) : [];
  return `/${parts.filter((part) => /^[a-z-]{1,30}$/.test(part)).join("/")}`;
};
/** "inline" and "eval" as they are, an address without its path. */
const originOf = (address: unknown) => {
  const text = typeof address === "string" ? address : "";
  if (/^[a-z-]{1,20}$/.test(text)) return text;
  return URL.canParse(text) ? `${new URL(text).protocol}//${new URL(text).host}`.slice(0, 100) : "unknown";
};

function write(rule: unknown, page: unknown, refused: unknown) {
  const from = originOf(refused);
  // Add-ons of the visitor's browser break the rules on every site.
  if (/extension:|^about:|^unknown$/.test(from)) return;
  const what = {
    rule: String(rule)
      .slice(0, 40)
      .replace(/[^a-z-]/g, ""),
    page: kindOfPage(page),
    from,
  };
  const key = JSON.stringify(what);
  const now = Date.now();
  const known = seen.get(key);
  if (known && known.until > now) {
    known.count++;
    return;
  }
  if (!known && seen.size >= MOST_KINDS) return;
  console.warn(JSON.stringify({ msg: "page policy broken", ...what, before: known?.count ?? 0 }));
  seen.set(key, { count: 0, until: now + HOUR });
}

const MOST_FAULTS = 200;
let faults = { count: 0, until: 0 };

/** A fault of a page in a browser: a line in the log, and a count in the metrics of the server. */
function fault({ name, stack, page, build }: Record<string, unknown>) {
  const now = Date.now();
  if (faults.until <= now) faults = { count: 0, until: now + HOUR };
  if (++faults.count > MOST_FAULTS) return;
  const short = (text: unknown, most: number) => (typeof text === "string" ? text.slice(0, most) : "");
  console.warn(
    JSON.stringify({
      msg: "page fault",
      name: short(name, 40).replace(/[^A-Za-z]/g, ""),
      stack: (Array.isArray(stack) ? stack : []).slice(0, 5).map((line) => short(line, 200)),
      page: kindOfPage(`https://site${short(page, 200)}`),
      build: short(build, 40).replace(/[^\w.:-]/g, ""),
    }),
  );
  fetch(`${process.env.API_URL ?? "http://127.0.0.1:4320"}/v1/page-faults`, { method: "POST" }).catch(() => {});
}

/** The body, or nothing when it is too long. Its length may not be named, so it is counted while it comes. */
async function bodyOf(request: Request): Promise<string> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of request.body ?? []) {
    length += part.length;
    if (length > MOST_BYTES) return "";
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}

export const POST: APIRoute = async ({ request }) => {
  let sent: unknown;
  try {
    sent = JSON.parse(await bodyOf(request));
  } catch {
    return new Response(null, { status: 400 });
  }
  // Older browsers send one report, newer ones a list.
  for (const one of Array.isArray(sent) ? sent.slice(0, 20) : [sent]) {
    const old = one?.["csp-report"];
    if (one?.type === "page-fault") fault(one);
    else if (old)
      write(old["effective-directive"] ?? old["violated-directive"], old["document-uri"], old["blocked-uri"]);
    else if (one?.type === "csp-violation") {
      write(one.body?.effectiveDirective, one.body?.documentURL, one.body?.blockedURL);
    }
  }
  return new Response(null, { status: 204 });
};

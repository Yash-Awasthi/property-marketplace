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
  const text = String(address ?? "");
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

export async function POST(request: Request) {
  const text =
    Number(request.headers.get("content-length") ?? 0) > MOST_BYTES ? "" : await request.text().catch(() => "");
  let sent: unknown;
  try {
    sent = JSON.parse(text.slice(0, MOST_BYTES));
  } catch {
    return new Response(null, { status: 400 });
  }
  // Older browsers send one report, newer ones a list.
  for (const one of Array.isArray(sent) ? sent.slice(0, 20) : [sent]) {
    const old = one?.["csp-report"];
    if (old) write(old["effective-directive"] ?? old["violated-directive"], old["document-uri"], old["blocked-uri"]);
    else if (one?.type === "csp-violation") {
      write(one.body?.effectiveDirective, one.body?.documentURL, one.body?.blockedURL);
    }
  }
  return new Response(null, { status: 204 });
}

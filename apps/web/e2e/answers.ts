import type { Page } from "@playwright/test";

export const AT = "2026-01-15T10:00:00.000Z";
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

class Refusal {
  constructor(
    readonly status: number,
    readonly json: object,
  ) {}
}
/** The server says no. `extra` stands beside the code, as the server sends it. */
export const refusal = (status: number, code: string, message = "Refused.", extra: object = {}) =>
  new Refusal(status, { code, message, ...extra });

/** Several answers in a row to the same question. The last one stays. */
class Turns {
  private at = 0;
  constructor(private readonly all: unknown[]) {}
  next = () => this.all[Math.min(this.at++, this.all.length - 1)];
}
export const inTurn = (...all: unknown[]) => new Turns(all);

export type Sent = [request: string, body: unknown];

/**
 * Answers in place of the server, by "GET /path". Gives what the page sent, in order. A function is asked each time.
 * Other reads go on to the real server, but a write that no test expected is refused and still listed.
 */
export async function answers(page: Page, replies: Record<string, unknown>): Promise<Sent[]> {
  const sent: Sent[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/v1/"),
    (route) => {
      const request = route.request();
      const { pathname, search } = new URL(request.url());
      const name = `${request.method()} ${pathname.slice(3)}`;
      const known = `${name}${search}` in replies ? `${name}${search}` : name;
      const reading = request.method() === "GET";
      // Every map that opens is counted. No test here is about that.
      if (name === "POST /map-loads") return route.fulfill({ json: { open: true } });
      if (!reading) sent.push([`${name}${search}`, request.postDataJSON()]);
      if (!(known in replies)) {
        return reading ? route.fallback() : route.fulfill({ status: 404, json: { code: "UNEXPECTED", message: name } });
      }
      const reply = replies[known];
      const now = reply instanceof Turns ? reply.next() : typeof reply === "function" ? reply() : reply;
      if (now instanceof Refusal) return route.fulfill(now);
      return now === null ? route.fulfill({ status: 204 }) : route.fulfill({ json: now });
    },
  );
  return sent;
}

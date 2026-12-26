/** Tells the site of a fault in this browser. No message, number or typed text goes with it. */
let sent = 0;

export function reportFault(error: unknown) {
  if (sent >= 3 || !(error instanceof Error)) return;
  sent++;
  // Only the places in the code. The first line of a stack holds the message.
  const stack = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s*at |@\S+:\d+/.test(line))
    .slice(0, 5)
    .map((line) => line.trim().replace(/\?[^\s):]*/g, ""));
  const body = { type: "page-fault", name: error.name, stack, page: location.pathname, build: process.env.BUILD };
  // Named as JSON, because behind HTTPS the website refuses plain text from a browser that does not say where it is from.
  const headers = { "content-type": "application/json" };
  fetch("/page-report", { method: "POST", headers, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

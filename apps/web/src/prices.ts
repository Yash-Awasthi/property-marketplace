/** Another district, type or kind of offer changes only the list, so that the choice above it can move smoothly. */
const list = document.querySelector<HTMLElement>("[data-prices]");
const choices = () => document.querySelectorAll<HTMLAnchorElement>("[data-price-choice]");
let turn = 0;

/** Each link changes one thing and keeps what else is chosen now. */
function point() {
  const now = new URL(location.href);
  for (const link of choices()) {
    const [name, value] = link.dataset.priceChoice!.split("=") as [string, string];
    const url = new URL(now);
    url.searchParams.set(name, value);
    url.searchParams.delete("page");
    link.href = url.pathname + url.search;
  }
}
/** What the address leaves out, the page was made with. */
const chosen = Object.fromEntries(
  [...choices()]
    .filter((link) => link.ariaCurrent === "page")
    .map((link) => link.dataset.priceChoice!.split("=") as [string, string]),
);
function mark() {
  const now = new URL(location.href).searchParams;
  for (const link of choices()) {
    const [name, value] = link.dataset.priceChoice!.split("=") as [string, string];
    link.ariaCurrent = (now.get(name) ?? chosen[name]) === value ? "page" : null;
  }
}

async function open(href: string) {
  if (!list) return location.assign(href);
  const now = ++turn;
  history.pushState(null, "", href);
  mark();
  point();
  list.ariaBusy = "true";
  try {
    const reply = await fetch(href);
    if (!reply.ok) throw new Error(`Prices: ${reply.status}`);
    const page = new DOMParser().parseFromString(await reply.text(), "text/html");
    if (now !== turn) return;
    const next = page.querySelector("[data-prices]")!;
    list.replaceChildren(...[...next.childNodes].map((node) => document.importNode(node, true)));
    list.ariaBusy = null;
  } catch {
    if (now === turn) location.reload();
  }
}

if (list) {
  point();
  document.addEventListener("click", (event) => {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>("[data-price-choice]");
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.ariaCurrent !== "page") void open(link.href);
  });
  document.addEventListener("open-prices", (event) => {
    event.preventDefault();
    void open((event as CustomEvent<string>).detail);
  });
  addEventListener("popstate", () => location.reload());
}

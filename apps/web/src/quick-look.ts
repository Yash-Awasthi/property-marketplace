/** A closer look at a property without leaving the list. The card is a link and works without this. */
import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Property } from "@/lib/types";
import styles from "./quick-look.module.css";

const lang = document.documentElement.lang as Language;
const t = pick(lang);

/** Text is only ever set as text, because sellers write it. */
function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}
function icon(name: string) {
  const [svg, use] = ["svg", "use"].map((tag) => document.createElementNS("http://www.w3.org/2000/svg", tag));
  svg!.setAttribute("class", "icon");
  svg!.setAttribute("aria-hidden", "true");
  use!.setAttribute("href", `/icons/ui-1.svg#${name}`);
  svg!.append(use!);
  return svg!;
}
function iconButton(name: string, label: string, run: () => void, className = "") {
  const button = make("button", className);
  button.type = "button";
  button.ariaLabel = label;
  button.append(icon(name));
  button.addEventListener("click", run);
  return button;
}

const ROLES: Record<string, string> = {
  owner: t("Owner", "मालिक"),
  broker: t("Broker", "ब्रोकर"),
  builder: t("Builder", "बिल्डर"),
};

function pictures(property: Property, alt: string) {
  const box = make("div", styles.photos);
  const photos = property.media.filter((item) => item.kind === "photo" && item.variants.length);
  if (!photos.length) return box;
  let at = 0;
  const count = make("span");
  const show = () => {
    const { variants } = photos[at]!;
    const image = make("img");
    image.sizes = "(max-width: 720px) 100vw, 520px";
    image.srcset = variants.map(({ url, width }) => `${url} ${width}w`).join(", ");
    image.src = variants[0]!.url;
    image.alt = `${alt}, ${at + 1}`;
    box.querySelector("img")?.remove();
    box.prepend(image);
    count.textContent = `${at + 1} / ${photos.length}`;
  };
  const step = (by: number) => {
    at = (at + by + photos.length) % photos.length;
    show();
  };
  show();
  if (photos.length > 1) {
    const steps = make("div", styles.steps);
    steps.append(
      iconButton("caret-left", t("Previous photo", "पिछली फ़ोटो"), () => step(-1)),
      count,
      iconButton("caret-right", t("Next photo", "अगली फ़ोटो"), () => step(1)),
    );
    box.append(steps);
    box.dataset.step = "";
    box.addEventListener("step", (event) => step((event as CustomEvent<number>).detail));
  }
  return box;
}

const dialog = make("dialog", styles.look);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener("keydown", ({ key }) => {
  const by = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  if (by) dialog.querySelector("[data-step]")?.dispatchEvent(new CustomEvent("step", { detail: by }));
});
document.body.append(dialog);

export async function look(card: HTMLElement) {
  const link = card.querySelector<HTMLAnchorElement>("a")!;
  const said = card.querySelector("h2, h3")!.textContent!;
  dialog.ariaLabel = said;
  const closer = iconButton("x", t("Close", "बंद करें"), () => dialog.close(), styles.close);
  const inside = make("div", styles.inside);
  const text = make("div", styles.text);
  const heading = make("h2", "", said);
  const open = make("a", ui.button, t("Open the full page", "पूरा पेज खोलें"));
  open.href = link.href;
  open.append(icon("arrow-right"));
  text.append(
    ...[...card.querySelectorAll("[data-price]")].map((price) => make("p", styles.price, price.textContent!)),
    heading,
    ...[...card.querySelectorAll("[data-line]")].map((line) => make("p", styles.soft, line.textContent!)),
  );
  const waiting = make("p", ui.waiting, t("Loading", "लोड हो रहा है"));
  text.append(waiting, open);
  inside.append(make("div", styles.photos), text);
  dialog.replaceChildren(closer, inside);
  dialog.showModal();

  const reply = await fetch(`/v1/properties/${card.dataset.card}`).catch(() => null);
  const property = reply?.ok ? ((await reply.json()) as Property) : null;
  if (!inside.isConnected) return;
  if (!property?.media) {
    waiting.className = ui.fault!;
    waiting.textContent = t(
      "The details could not be loaded. The full page may still open.",
      "जानकारी लोड नहीं हो सकी। पूरा पेज शायद खुल जाए।",
    );
    return;
  }
  inside.firstChild!.replaceWith(pictures(property, said));
  const sellers = make("ul", styles.sellers);
  for (const seller of property.sellers.slice(0, 4)) {
    const row = make("li");
    const checks = seller.checks.length + seller.authority.length;
    row.append(
      make("strong", "", ROLES[seller.role] ?? seller.name),
      make("span", "", money(seller.pricePaise, lang, true)),
      make(
        "small",
        "",
        seller.proven
          ? t("Ownership papers checked", "मालिकाना कागज़ जाँचे गए")
          : t(`${checks} ${checks === 1 ? "check" : "checks"} passed`, `${checks} जाँच सही`),
      ),
    );
    sellers.append(row);
  }
  waiting.replaceWith(sellers);
}

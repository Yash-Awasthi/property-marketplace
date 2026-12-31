/** Places while somebody types, and the last searches of this device before that. The field works without it. */
import { placeName } from "@/lib/paths";
import { pick } from "@/lib/pick";
import { searches } from "@/lib/recent-searches";
import type { Language } from "@/lib/site";
import type { Locality } from "@/lib/types";

interface Choice {
  text: string;
  /** A search done before opens at once. A place only fills the field. */
  href?: string;
}

const lang = document.documentElement.lang as Language;
const t = pick(lang);
const WAIT_MS = 140;

for (const [number, box] of document.querySelectorAll<HTMLElement>("[data-suggest]").entries()) {
  const input = box.querySelector("input")!;
  const list = document.createElement("div");
  list.id = `suggest-${number}`;
  list.className = "suggest";
  list.role = "listbox";
  list.ariaLabel = t("Suggestions", "सुझाव");
  list.hidden = true;
  box.append(list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.ariaExpanded = "false";

  let active = -1;
  let shown: Choice[] = [];
  let timer = 0;
  let request: AbortController | undefined;

  const close = () => {
    clearTimeout(timer);
    request?.abort();
    list.hidden = true;
    input.ariaExpanded = "false";
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const take = ({ text, href }: Choice) => {
    if (href) {
      location.href = href;
      return;
    }
    input.value = text;
    close();
  };
  const mark = (next: number) => {
    active = next;
    for (const [index, option] of list.querySelectorAll("[role=option]").entries())
      option.ariaSelected = String(index === active);
    input.setAttribute("aria-activedescendant", `${list.id}-${active}`);
  };
  const show = (choices: Choice[], heading?: string) => {
    shown = choices;
    active = -1;
    input.removeAttribute("aria-activedescendant");
    const parts = choices.map((choice, index) => {
      const option = document.createElement("div");
      option.id = `${list.id}-${index}`;
      option.role = "option";
      option.ariaSelected = "false";
      option.textContent = choice.text;
      // Before the field loses the focus, which closes the list.
      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => take(choice));
      return option;
    });
    const title = document.createElement("p");
    title.textContent = heading ?? "";
    title.role = "presentation";
    list.replaceChildren(...(heading ? [title] : []), ...parts);
    if (!heading) void import("@/lib/mark-typed").then(({ markTyped }) => markTyped(list, input.value));
    list.hidden = !choices.length;
    input.ariaExpanded = String(choices.length > 0);
  };
  const before = () =>
    show(
      searches().map(({ name, path }) => ({ text: name, href: `/${lang}${path}` })),
      t("Your last searches, kept on this device", "आपकी पिछली खोजें, इसी डिवाइस पर"),
    );
  const ask = () => {
    clearTimeout(timer);
    request?.abort();
    const words = input.value.trim();
    if (!words) return before();
    timer = window.setTimeout(() => {
      request = new AbortController();
      fetch(`/v1/localities?q=${encodeURIComponent(words.slice(0, 80))}`, { signal: request.signal })
        .then((reply) => (reply.ok ? (reply.json() as Promise<{ items: Locality[] }>) : { items: [] }))
        .then(({ items }) => {
          if (document.activeElement === input)
            show(items.slice(0, 6).map((place) => ({ text: placeName(lang, place) })));
        })
        .catch(() => {});
    }, WAIT_MS);
  };

  input.addEventListener("input", ask);
  input.addEventListener("focus", ask);
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (list.hidden || event.isComposing) return;
    if (event.key === "ArrowDown") mark((active + 1) % shown.length);
    else if (event.key === "ArrowUp") mark((active - 1 + shown.length) % shown.length);
    else if (event.key === "Enter" && active >= 0) take(shown[active]!);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
  });
}

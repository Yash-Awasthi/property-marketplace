import { markTyped } from "@/lib/mark-typed";
import { icon, make, makeRoom, nameOf, openLayer, put, say, stand } from "./layer";

/** From this many choices on, typing is faster than looking. */
const LONG = 12;
let count = 0;

const row = (id: string, text: string, drawing?: string) =>
  make("div", { id, role: "option", tabindex: "-1" }, ...(drawing ? [icon(drawing)] : []), make("span", {}, text));

/** Moves the mark through the rows that are shown. Only the list scrolls, never the page. */
function marker(list: HTMLElement, holder: () => HTMLElement) {
  let at: HTMLElement | undefined;
  const rows = () =>
    [...list.querySelectorAll<HTMLElement>("[role=option]")].filter((one) => !one.hidden && !one.ariaDisabled);
  const mark = (to: HTMLElement | undefined, look = true) => {
    if (at) delete at.dataset.at;
    at = to;
    if (!to) return holder().removeAttribute("aria-activedescendant");
    to.dataset.at = "";
    holder().setAttribute("aria-activedescendant", to.id);
    if (!look) return;
    const [top, end] = [to.offsetTop, to.offsetTop + to.offsetHeight];
    if (top < list.scrollTop) list.scrollTop = top - 8;
    else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight + 8;
  };
  const step = (key: string) => {
    const all = rows();
    const now = at ? all.indexOf(at) : -1;
    const beside = Number(list.dataset.rows ?? 0);
    const to: Record<string, number> = {
      ArrowDown: now + 1 >= all.length ? 0 : now + 1,
      ArrowUp: now <= 0 ? all.length - 1 : now - 1,
      PageDown: Math.min(all.length - 1, now + 7),
      PageUp: Math.max(0, now - 7),
      Home: 0,
      End: all.length - 1,
      ...(beside && {
        ArrowRight: Math.min(all.length - 1, now < beside ? now + beside : now),
        ArrowLeft: now >= beside ? now - beside : now,
      }),
    };
    if (!(key in to)) return false;
    mark(all[to[key]!]);
    return true;
  };
  return { rows, mark, step, at: () => at };
}

/** The list of a select. The select itself keeps the value, so forms, labels and checks stay as they are. */
export function openList(field: HTMLSelectElement) {
  const id = `own-${++count}`;
  const { panel, close } = openLayer(field, "own-list", 190, () => field.removeAttribute("aria-expanded"));
  field.setAttribute("aria-expanded", "true");
  const list = make("div", { id, class: "own-rows", role: "listbox", tabindex: "-1", "aria-label": nameOf(field) });
  const values = new Map<HTMLElement, HTMLOptionElement>();
  for (const option of field.options) {
    if (option.hidden) continue;
    const item = row(`${id}-${option.index}`, option.text, option.dataset.icon);
    item.ariaSelected = String(option.selected);
    if (option.disabled) item.ariaDisabled = "true";
    if (option.selected) item.append(icon("check", 18));
    values.set(item, option);
    list.append(item);
  }
  let find: HTMLInputElement | undefined;
  const none = make("p", { role: "status" }, "");
  if (values.size >= LONG) {
    const words = say("Find in the list", "सूची में खोजें");
    find = make("input", {
      role: "combobox",
      "aria-expanded": "true",
      "aria-controls": id,
      "aria-autocomplete": "list",
      "aria-label": words,
      placeholder: words,
      autocomplete: "off",
      spellcheck: "false",
      // Not a field of the form around it.
      form: "",
    });
    panel.append(make("div", { class: "own-find" }, icon("magnifying-glass", 18), find));
  }
  panel.append(list, none);
  const holder = () => (document.activeElement === find ? find! : list);
  const { rows, mark, step, at } = marker(list, holder);
  const choose = (item: HTMLElement | undefined) => {
    const option = item && values.get(item);
    if (!option || option.disabled) return;
    const changed = field.value !== option.value;
    close();
    if (changed) put(field, option.value);
  };
  list.addEventListener("click", (event) =>
    choose((event.target as Element).closest<HTMLElement>("[role=option]") ?? undefined),
  );
  list.addEventListener("pointermove", (event) => {
    const item = (event.target as Element).closest<HTMLElement>("[role=option]");
    if (event.pointerType === "mouse" && item && item !== at() && !item.ariaDisabled) mark(item, false);
  });
  find?.addEventListener("input", () => {
    const sought = find.value.trim().toLowerCase();
    for (const item of values.keys()) item.hidden = !item.textContent!.toLowerCase().includes(sought);
    markTyped(list, sought);
    const left = rows();
    none.textContent = left.length ? "" : say("Nothing with this name.", "इस नाम से कुछ नहीं मिला।");
    mark(left[0]);
  });
  let typed = "";
  let forget: ReturnType<typeof setTimeout>;
  panel.addEventListener("keydown", (event) => {
    if (event.target === find && (event.key === "Home" || event.key === "End")) return;
    if (step(event.key)) event.preventDefault();
    else if (event.key === "Enter" || (event.key === " " && event.target !== find && !typed)) {
      event.preventDefault();
      choose(at());
    } else if (event.target !== find && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      clearTimeout(forget);
      typed += event.key.toLowerCase();
      forget = setTimeout(() => {
        typed = "";
      }, 700);
      mark(rows().find((item) => item.textContent!.trim().toLowerCase().startsWith(typed)) ?? at());
    }
  });
  // On a touch screen the field would bring up the keyboard before the list is read.
  const first = find && matchMedia("(hover: hover)").matches ? find : list;
  first.focus({ preventScroll: true });
  const start = [...values].find(([, option]) => option.selected)?.[0] ?? rows()[0];
  requestAnimationFrame(() => mark(start));
}

/**
 * Suggestions below a field in which anything can be written. The field keeps the focus.
 * `used`: somebody has typed or pressed there already.
 */
export function suggestFor(field: HTMLInputElement, used: boolean) {
  const source = document.getElementById(field.dataset.list ?? "") as HTMLDataListElement | null;
  if (!source || field.dataset.suggests !== undefined) return;
  field.dataset.suggests = "";
  const id = `own-${++count}`;
  const list = make("div", { id, class: "own-rows", role: "listbox" });
  const panel = make("div", { class: "own-panel own-list own-near", popover: "manual" }, list);
  (field.closest("dialog[open]") ?? document.body).append(panel);
  field.role = "combobox";
  field.autocomplete = "off";
  field.setAttribute("aria-controls", id);
  field.ariaExpanded = "false";
  const { rows, mark, step, at } = marker(list, () => field);
  const shown = () => panel.matches(":popover-open");
  const hide = () => {
    if (shown()) panel.hidePopover();
    field.ariaExpanded = "false";
    // Out of sight it would be a second thing with the name of the field.
    list.ariaLabel = null;
    mark(undefined);
  };
  const place = (event?: Event) => {
    const own = event?.target instanceof Node && panel.contains(event.target);
    if (shown() && !own) stand(panel, field, 220);
  };
  const fill = () => {
    const sought = field.value.trim().toLowerCase();
    const fits = [...source.options]
      .map((option) => ({ value: option.value, text: option.label || option.value }))
      .filter(({ value, text }) => value.toLowerCase() !== sought && `${value} ${text}`.toLowerCase().includes(sought))
      .slice(0, 40);
    list.replaceChildren(
      ...fits.map(({ value, text }, index) => {
        const item = row(`${id}-${index}`, text);
        item.dataset.value = value;
        return item;
      }),
    );
    markTyped(list, sought);
    if (!fits.length) return hide();
    const first = !shown();
    if (first) panel.showPopover();
    field.ariaExpanded = "true";
    list.ariaLabel = nameOf(field);
    mark(undefined);
    const height = stand(panel, field, 220);
    if (first) makeRoom(field, height);
  };
  const take = (item: HTMLElement) => {
    put(field, item.dataset.value!);
    hide();
  };
  let own = false;
  field.addEventListener("input", () => !own && fill());
  field.addEventListener("click", fill);
  field.addEventListener("blur", hide);
  field.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && shown()) {
      event.preventDefault();
      event.stopPropagation();
      hide();
    } else if (event.key === "Enter" && shown() && at()) {
      event.preventDefault();
      own = true;
      take(at()!);
      own = false;
    } else if (event.key === "ArrowDown" && !shown()) fill();
    else if (shown() && event.key.startsWith("Arrow") && rows().length && /Up|Down/.test(event.key)) {
      event.preventDefault();
      step(event.key);
    }
  });
  // Before the field loses the focus.
  panel.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const item = (event.target as Element).closest<HTMLElement>("[role=option]");
    if (!item || event.pointerType !== "mouse") return;
    own = true;
    take(item);
    own = false;
  });
  // A finger may also want to scroll the list.
  panel.addEventListener("click", (event) => {
    const item = (event.target as Element).closest<HTMLElement>("[role=option]");
    if (!item || !shown()) return;
    own = true;
    take(item);
    own = false;
  });
  // Some lists come from the server after the typing.
  new MutationObserver(() => document.activeElement === field && !own && fill()).observe(source, {
    childList: true,
    subtree: true,
  });
  addEventListener("scroll", place, { capture: true, passive: true });
  addEventListener("resize", place);
  if (field.value === "" || (used && document.activeElement === field)) fill();
}

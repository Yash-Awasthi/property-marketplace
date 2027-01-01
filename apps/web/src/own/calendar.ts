import { icon, lang, make, nameOf, openLayer, put, say } from "./layer";

const DAY = 86_400_000;
/** Days are counted without a time zone: what is chosen is the date on the wall. */
const stamp = (day: string) => Date.parse(`${day}T00:00Z`);
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const words = (day: string, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang() === "hi" ? "hi-IN" : "en-IN", { timeZone: "UTC", ...how }).format(stamp(day));
const clock = (time: string) =>
  new Intl.DateTimeFormat(lang() === "hi" ? "hi-IN" : "en-IN", {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(Date.parse(`2024-01-01T${time}Z`));
const today = () => {
  const now = new Date();
  return dayOf(now.getTime() - now.getTimezoneOffset() * 60_000);
};

/** A month of days, with times beside it where the field asks for one. OK takes the choice, everything else leaves it. */
export function openCalendar(field: HTMLInputElement) {
  const timed = field.type === "datetime-local";
  const [min, max] = [field.min.slice(0, timed ? 16 : 10), field.max.slice(0, timed ? 16 : 10)];
  const dayFits = (day: string) => (!min || day >= min.slice(0, 10)) && (!max || day <= max.slice(0, 10));
  const fits = (value: string) => (!min || value >= min) && (!max || value <= max);
  const near = (day: string) =>
    min && day < min.slice(0, 10) ? min.slice(0, 10) : max && day > max.slice(0, 10) ? max.slice(0, 10) : day;

  let day = field.value.slice(0, 10);
  let time = field.value.slice(11, 16);
  /** The day the keyboard stands on. */
  let at = day || near(today());
  let months = false;

  const { panel, close } = openLayer(field, "own-calendar", timed ? 452 : 332);
  panel.role = "dialog";
  panel.ariaLabel = nameOf(field);
  const button = (label: string, drawing: string, act: () => void) => {
    const one = make("button", { type: "button", "aria-label": label }, icon(drawing, 18));
    one.addEventListener("click", act);
    return one;
  };
  const jump = (by: number) => {
    const date = new Date(stamp(`${at.slice(0, 7)}-01`));
    date.setUTCMonth(date.getUTCMonth() + (months ? by * 12 : by));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    at = near(`${dayOf(date.getTime()).slice(0, 8)}${String(Math.min(last, Number(at.slice(8)))).padStart(2, "0")}`);
    draw();
  };
  const back = button(say("Earlier", "पहले"), "caret-left", () => jump(-1));
  const on = button(say("Later", "बाद में"), "caret-right", () => jump(1));
  const title = make("button", { type: "button", class: "own-title", "aria-live": "polite" });
  title.addEventListener("click", () => {
    months = !months;
    draw();
  });
  const grid = make("div", { class: "own-grid" });
  const left = make("div", { class: "own-month" }, make("div", { class: "own-bar" }, title, back, on), grid);
  const times = make("div", { class: "own-times", role: "listbox", "aria-label": say("Time", "समय") });
  const said = make("p", { role: "status" });
  const clear = make("button", { type: "button", class: "own-plain" }, say("Clear", "हटाएँ"));
  const now = make("button", { type: "button", class: "own-plain" }, say("Today", "आज"));
  const ok = make("button", { type: "button", class: "own-ok" }, icon("check", 18), say("OK", "ठीक है"));
  clear.hidden = field.required || !field.value;
  now.hidden = !dayFits(today());
  panel.append(
    make("div", { class: "own-body" }, left, ...(timed ? [times] : [])),
    said,
    make("div", { class: "own-foot" }, clear, now, ok),
  );

  const value = () => (timed ? `${day}T${time}` : day);
  const whole = () => Boolean(day && (!timed || time) && fits(value()));
  const steps = Math.max(15, Math.round((Number(field.step) || 0) / 60));
  const drawTimes = () => {
    if (!timed) return;
    const all = Array.from({ length: Math.floor(1440 / steps) }, (_, index) => {
      const minutes = index * steps;
      return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    });
    if (time && !all.includes(time)) all.push(time);
    times.replaceChildren(
      ...all.sort().map((one) => {
        const item = make("button", { type: "button", role: "option", "data-time": one }, clock(one));
        item.ariaSelected = String(one === time);
        item.disabled = !fits(`${day || at}T${one}`);
        return item;
      }),
    );
  };
  const draw = () => {
    const first = `${at.slice(0, 7)}-01`;
    title.replaceChildren(
      make("span", {}, months ? at.slice(0, 4) : words(first, { month: "long", year: "numeric" })),
      icon("caret-right", 14),
    );
    title.ariaExpanded = String(months);
    title.title = "";
    grid.dataset.months = months ? "" : "no";
    if (months) {
      grid.replaceChildren(
        ...Array.from({ length: 12 }, (_, index) => {
          const month = `${at.slice(0, 5)}${String(index + 1).padStart(2, "0")}`;
          const one = make("button", { type: "button", "data-month": month }, words(`${month}-01`, { month: "short" }));
          one.ariaPressed = String(month === at.slice(0, 7));
          one.disabled = Boolean((min && month < min.slice(0, 7)) || (max && month > max.slice(0, 7)));
          return one;
        }),
      );
      back.disabled = Boolean(min && `${Number(at.slice(0, 4)) - 1}` < min.slice(0, 4));
      on.disabled = Boolean(max && `${Number(at.slice(0, 4)) + 1}` > max.slice(0, 4));
    } else {
      const start = stamp(first) - new Date(stamp(first)).getUTCDay() * DAY;
      const heads = Array.from({ length: 7 }, (_, index) =>
        make(
          "span",
          { "aria-hidden": "true" },
          words(dayOf(start + index * DAY), { weekday: "short" }).slice(0, lang() === "hi" ? undefined : 2),
        ),
      );
      const length = new Date(Date.UTC(Number(at.slice(0, 4)), Number(at.slice(5, 7)), 0)).getUTCDate();
      const cells = Math.ceil((new Date(stamp(first)).getUTCDay() + length) / 7) * 7;
      grid.replaceChildren(
        ...heads,
        ...Array.from({ length: cells }, (_, index) => {
          const one = dayOf(start + index * DAY);
          const cell = make(
            "button",
            {
              type: "button",
              "data-day": one,
              tabindex: one === at ? "0" : "-1",
              "aria-label": words(one, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
            },
            String(Number(one.slice(8))),
          );
          cell.ariaPressed = String(one === day);
          cell.disabled = !dayFits(one);
          if (one.slice(0, 7) !== at.slice(0, 7)) cell.dataset.other = "";
          if (one === today()) cell.setAttribute("aria-current", "date");
          return cell;
        }),
      );
      back.disabled = Boolean(min && at.slice(0, 7) <= min.slice(0, 7));
      on.disabled = Boolean(max && at.slice(0, 7) >= max.slice(0, 7));
    }
    said.textContent = !day
      ? say("Choose a day", "दिन चुनें")
      : `${words(day, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}${
          !timed ? "" : !time ? `: ${say("now choose a time", "अब समय चुनें")}` : `, ${clock(time)}`
        }`;
    ok.disabled = !whole();
  };
  const pick = (one: string) => {
    at = one;
    day = one;
    if (timed && time && !fits(`${day}T${time}`)) time = "";
    draw();
    drawTimes();
  };
  const stay = () => grid.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus({ preventScroll: true });
  const accept = () => {
    if (!whole()) return;
    close();
    if (field.value !== value()) put(field, value());
  };
  grid.addEventListener("click", (event) => {
    const one = (event.target as Element).closest<HTMLElement>("button");
    if (one?.dataset.month) {
      at = near(`${one.dataset.month}-${at.slice(8) > "28" ? "28" : at.slice(8)}`);
      months = false;
      draw();
    } else if (one?.dataset.day) {
      // A second press on the day that is chosen says OK, as many expect. The first one drew the days anew, and a browser
      // sends no double click to a button that has come since.
      if (event.detail > 1 && one.dataset.day === day && whole()) return accept();
      pick(one.dataset.day);
    }
    stay();
  });
  grid.addEventListener("keydown", (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (months || !(by || /^Page|^Home$|^End$|^Enter$/.test(event.key))) return;
    if (event.key === "Enter") {
      if (at !== day || !whole()) return;
      event.preventDefault();
      return accept();
    }
    event.preventDefault();
    if (by) at = near(dayOf(stamp(at) + by * DAY));
    else if (event.key.startsWith("Page")) {
      jump(event.key === "PageUp" ? -1 : 1);
      return stay();
    } else {
      const week = new Date(stamp(at)).getUTCDay();
      at = near(dayOf(stamp(at) + (event.key === "Home" ? -week : 6 - week) * DAY));
    }
    draw();
    stay();
  });
  times.addEventListener("click", (event) => {
    const one = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!one) return;
    time = one.dataset.time!;
    if (!day) day = at;
    for (const each of times.querySelectorAll("button")) each.ariaSelected = String(each === one);
    draw();
  });
  times.addEventListener("keydown", (event) => {
    const by = { ArrowUp: "previousElementSibling", ArrowDown: "nextElementSibling" }[event.key];
    if (!by) return;
    event.preventDefault();
    let next = document.activeElement as HTMLButtonElement | null;
    do next = next?.[by as "nextElementSibling"] as HTMLButtonElement | null;
    while (next?.disabled);
    next?.focus();
  });
  clear.addEventListener("click", () => {
    close();
    put(field, "");
  });
  now.addEventListener("click", () => {
    months = false;
    pick(today());
    stay();
  });
  ok.addEventListener("click", accept);
  draw();
  drawTimes();
  stay();
  // The usual hours stand in view before anything is chosen.
  const seen = () => times.querySelector<HTMLElement>(`[data-time="${time || "10:00"}"]`);
  requestAnimationFrame(() => {
    const one = seen();
    if (!one) return;
    times.scrollTop = one.offsetTop - 60;
    times.scrollLeft = one.offsetLeft - 60;
  });
}

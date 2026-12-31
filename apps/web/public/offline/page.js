// The page without a connection. The list is written by the saved page (components/offline-list.ts).
try {
  // As lib/theme.ts does on the site.
  const theme = localStorage.getItem("theme");
  if (theme === "black" || (theme === "device" && matchMedia("(prefers-color-scheme: dark)").matches))
    document.documentElement.dataset.theme = "black";
} catch {}

const again = () => location.reload();
document.getElementById("again").addEventListener("click", again);

// The signal of the browser can come before the connection carries anything, and comes only once. So the page asks.
let timer;
let pause = 1000;
const look = async () => {
  clearTimeout(timer);
  if (navigator.onLine)
    try {
      await fetch("/robots.txt", { method: "HEAD", cache: "no-store" });
      return again();
    } catch {}
  timer = setTimeout(look, pause);
  pause = Math.min(pause * 2, 30_000);
};
addEventListener("online", () => {
  pause = 1000;
  void look();
});
timer = setTimeout(look, pause);

try {
  const { at, value } = JSON.parse(localStorage.getItem("kept:offline-saved"));
  // The website drops the list after seven days too, but only when it can run.
  if (value.length && Date.now() - at < 7 * 86_400_000) {
    const list = document.getElementById("list");
    for (const { place, name } of value) {
      const item = document.createElement("li");
      item.textContent = [name, place].filter(Boolean).join(", ");
      list.append(item);
    }
    const locale = document.documentElement.lang === "hi" ? "hi-IN" : "en-IN";
    document.getElementById("at").textContent = new Date(at).toLocaleDateString(locale, { dateStyle: "medium" });
    document.getElementById("saved").hidden = false;
  }
} catch {}

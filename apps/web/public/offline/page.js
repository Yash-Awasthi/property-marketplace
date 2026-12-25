// The page without a connection. The list is written by the saved page (components/offline-list.ts).
const again = () => location.reload();
document.getElementById("again").addEventListener("click", again);
addEventListener("online", again);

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

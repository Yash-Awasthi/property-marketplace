import { forgetRecent, recent } from "@/lib/recent";
import "./adverts";
import "./land-map";

document.querySelector("[data-close-advert]")?.addEventListener("click", (event) => {
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store is not in every browser we support
  document.cookie = `advert_closed=1; path=/; max-age=${30 * 86_400}; samesite=lax`;
  (event.currentTarget as Element).closest("aside")?.remove();
});

const box = document.querySelector<HTMLElement>("[data-recent]");
const seen = recent();
if (box && seen.length) {
  box.querySelector("ul")!.append(
    ...seen.map(({ path, name }) => {
      const [line, link] = [document.createElement("li"), document.createElement("a")];
      link.href = `/${document.documentElement.lang}${path}`;
      link.textContent = name;
      line.append(link);
      return line;
    }),
  );
  box.querySelector("button")!.addEventListener("click", () => {
    forgetRecent();
    box.remove();
  });
  box.hidden = false;
}

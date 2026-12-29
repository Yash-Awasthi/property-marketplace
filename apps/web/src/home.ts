import { forgetRecent, recent } from "@/lib/recent";
import "./land-map";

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

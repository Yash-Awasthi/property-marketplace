/** What a monthly payment and savings buy. The page is complete without this; it then shows the first example. */
import { affordable } from "@/lib/calculators";
import { money } from "@/lib/format";
import type { Language } from "@/lib/site";

const form = document.querySelector<HTMLFormElement>("[data-budget]");
if (form) {
  const lang = form.dataset.lang as Language;
  const part = (name: string) => form.querySelector<HTMLInputElement>(`[data-part="${name}"]`)!;
  const show = (name: string, rupees: number) => {
    form.querySelector(`[data-shows="${name}"]`)!.textContent = money(rupees * 100, lang);
  };
  const update = () => {
    const monthly = Number(part("monthly").value);
    const savings = Number(part("savings").value);
    const price = affordable(monthly, savings, Number(part("rate").value), Number(part("years").value));
    show("monthly", monthly);
    show("savings", savings);
    show("price", price);
    form.querySelector<HTMLInputElement>("[name=maxPrice]")!.value = String(price);
    for (const slider of form.querySelectorAll<HTMLInputElement>("input[type=range]")) {
      const share = (Number(slider.value) - Number(slider.min)) / (Number(slider.max) - Number(slider.min));
      slider.style.setProperty("--done", `${share * 100}%`);
    }
  };
  form.addEventListener("input", update);
  update();
}

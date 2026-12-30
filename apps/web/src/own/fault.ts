import { boxOf, inner } from "@/lib/scale";
import { make, say } from "./layer";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What is wrong and what to do, in the language of the page and not in that of the browser. */
function words(field: Field): string {
  const { validity } = field;
  if (validity.customError) return field.validationMessage;
  const kind = field.type;
  if (validity.valueMissing) {
    if (kind === "checkbox") return say("Tick this box to go on.", "आगे बढ़ने के लिए यह बॉक्स चुनें।");
    if (kind === "radio") return say("Choose one of these.", "इनमें से एक चुनें।");
    if (kind === "file") return say("Choose a file.", "फ़ाइल चुनें।");
    if (field instanceof HTMLSelectElement) return say("Choose one from the list.", "सूची में से एक चुनें।");
    if (kind.startsWith("date")) return say("Choose a date.", "तारीख चुनें।");
    return say("Fill this in to go on.", "आगे बढ़ने के लिए इसे भरें।");
  }
  const told = field.title || field.dataset.tip;
  if (told && validity.patternMismatch) return told;
  if (validity.typeMismatch)
    return kind === "email"
      ? say("Write a whole email address, like name@example.com.", "पूरा ईमेल पता लिखें, जैसे name@example.com।")
      : say("Write a whole address that begins with https://", "https:// से शुरू होने वाला पूरा पता लिखें।");
  if (validity.tooShort) {
    const least = (field as HTMLInputElement).minLength;
    return say(`Write at least ${least} letters.`, `कम से कम ${least} अक्षर लिखें।`);
  }
  const { min, max } = field as HTMLInputElement;
  if (validity.rangeUnderflow)
    return kind.startsWith("date")
      ? say("Choose a later date.", "बाद की तारीख चुनें।")
      : say(`This must be ${min} or more.`, `यह ${min} या उससे ज़्यादा हो।`);
  if (validity.rangeOverflow)
    return kind.startsWith("date")
      ? say("Choose an earlier date.", "पहले की तारीख चुनें।")
      : say(`This must be ${max} or less.`, `यह ${max} या उससे कम हो।`);
  if (validity.stepMismatch) return say("Write a whole number.", "पूरी संख्या लिखें।");
  return say("Check what is written here.", "यहाँ जो लिखा है उसे जाँचें।");
}

let away: (() => void) | undefined;

/** Our own words at the first field that is not right. */
export function showFault(field: Field) {
  away?.();
  // Some fields lie unseen over what is drawn for them.
  const spot = field.offsetWidth > 24 ? field : ((field.closest("label") as HTMLElement | null) ?? field);
  const text = make("p", { class: "own-fault", role: "alert", popover: "manual" }, words(field));
  (field.closest("dialog[open]") ?? document.body).append(text);
  field.focus({ preventScroll: true });
  spot.scrollIntoView({ block: "center", behavior: "smooth" });
  text.showPopover();
  const place = () => {
    const box = boxOf(spot);
    text.style.left = `${Math.max(8, Math.min(box.left, inner().width - text.offsetWidth - 8))}px`;
    text.style.top = `${box.bottom + 10}px`;
  };
  place();
  addEventListener("scroll", place, { capture: true, passive: true });
  const wrong = field.ariaInvalid;
  field.ariaInvalid = "true";
  const done = () => {
    away = undefined;
    text.remove();
    field.ariaInvalid = wrong;
    removeEventListener("scroll", place, { capture: true });
    field.removeEventListener("input", done);
    field.removeEventListener("blur", done);
  };
  away = done;
  field.addEventListener("input", done);
  field.addEventListener("blur", done);
}

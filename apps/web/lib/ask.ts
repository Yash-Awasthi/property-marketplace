import { pressAgain, pressed } from "./press";

/** A question before something that is hard to undo. The way back comes first and has the focus. */
export function ask(question: string, yes: string, more?: string): Promise<boolean> {
  const button = pressed();
  const hindi = document.documentElement.lang === "hi";
  const dialog = document.createElement("dialog");
  dialog.className = "own-ask";
  dialog.setAttribute("aria-labelledby", "own-ask");
  const title = Object.assign(document.createElement("h2"), { id: "own-ask", textContent: question });
  const choice = (text: string, value: string) =>
    Object.assign(document.createElement("button"), { type: "submit", textContent: text, value });
  const form = Object.assign(document.createElement("form"), { method: "dialog" });
  form.append(choice(hindi ? "नहीं, रहने दें" : "No, keep it", ""), choice(yes, "yes"));
  dialog.append(title);
  if (more) dialog.append(Object.assign(document.createElement("p"), { textContent: more }));
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close());
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const agreed = dialog.returnValue === "yes";
      dialog.remove();
      button?.focus({ preventScroll: true });
      if (agreed) pressAgain(button);
      resolve(agreed);
    });
  });
}

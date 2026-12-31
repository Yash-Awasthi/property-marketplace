import { remember } from "@/lib/recent";
import { looksSignedIn } from "@/lib/signed-in";

const { id, path, name } = document.querySelector<HTMLElement>("[data-seen]")?.dataset ?? {};
if (id && path && name) {
  remember({ id, path, name });
  // Counts the view. For somebody signed in the button to save asks the same and shows the answer.
  if (!looksSignedIn())
    fetch(`/v1/properties/${id}/mine`).then(
      (reply) => reply.text(),
      () => {},
    );
}

const note = document.querySelector<HTMLElement>("[data-live-note]");
const propertyId = note?.dataset.liveNote;
function sayChanged() {
  if (!note || note.querySelector("p")) return;
  note.append(note.querySelector("template")!.content.cloneNode(true));
  note.querySelector("button")!.addEventListener("click", () => location.reload());
}
// Only somebody signed in has a live connection.
if (note && propertyId && looksSignedIn()) {
  const { connect } = await import("@/lib/live");
  connect({
    onOpen: (send) => send({ type: "property.watch", propertyId }),
    onEvent: (event) => {
      if (event.type === "offer.changed") sayChanged();
    },
  });
}

// A page shown again from this browser was checked meanwhile (public/sw.js).
navigator.serviceWorker?.addEventListener("message", ({ data }) => {
  if (data?.changed === location.href.split("#")[0]) sayChanged();
});

const visit = document.querySelector<HTMLElement>("[data-visit-list]");
if (visit) {
  // The prefix lets sign-out take it away with everything else kept here.
  const key = `kept::visit:${visit.dataset.visitList}`;
  const boxes = [...visit.querySelectorAll("input")];
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as { value?: string[] } | null;
    for (const box of boxes) box.checked = Boolean(kept?.value?.includes(box.value));
  } catch {}
  visit.addEventListener("change", () => {
    const value = boxes.filter((box) => box.checked).map((box) => box.value);
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }));
    } catch {}
  });
}

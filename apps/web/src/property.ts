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
// Only somebody signed in has a live connection.
if (note && propertyId && looksSignedIn()) {
  const { connect } = await import("@/lib/live");
  connect({
    onOpen: (send) => send({ type: "property.watch", propertyId }),
    onEvent: (event) => {
      if (event.type !== "offer.changed" || note.querySelector("p")) return;
      note.append(note.querySelector("template")!.content.cloneNode(true));
      note.querySelector("button")!.addEventListener("click", () => location.reload());
    },
  });
}

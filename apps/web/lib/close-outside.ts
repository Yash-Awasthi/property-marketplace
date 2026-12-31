/**
 * A press beside a window closes it. The window itself is also the target of a press on its own edge, so in browsers
 * without `closedby` the place of the press decides, and not the target.
 */
export function closeOutside(dialog: HTMLDialogElement) {
  dialog.setAttribute("closedby", "any");
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outside = ({ clientX: x, clientY: y }: PointerEvent) => {
    const box = dialog.getBoundingClientRect();
    return x < box.left || x > box.right || y < box.top || y > box.bottom;
  };
  let began = false;
  dialog.addEventListener("pointerdown", (event) => {
    began = outside(event);
  });
  // Both ends, so that marking words up to the edge does not close it.
  dialog.addEventListener("click", (event) => {
    if (began && outside(event as PointerEvent)) dialog.close();
    began = false;
  });
}

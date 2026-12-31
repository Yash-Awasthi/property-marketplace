/** Shows a part that needs React in a place of its own, which loads only now. */
export async function show(holder: Element, part: (react: typeof import("react")) => unknown) {
  const [react, { createRoot }] = await Promise.all([import("react"), import("react-dom/client")]);
  createRoot(holder).render(part(react) as never);
}

export const atEnd = () => document.body.appendChild(document.createElement("div"));

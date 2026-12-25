/** Typed changes to stored text, each with the stored value it was typed over. */
export type Edits = Record<string, { from: string | null; to: string }>;

/** The stored values with the changes on top. A change goes once its value was stored anew by anyone. */
export function withEdits<T extends Record<string, string | null>>(stored: T, edits: Edits): T {
  const kept = Object.entries(edits).filter(([key, edit]) => key in stored && stored[key] === edit.from);
  return { ...stored, ...Object.fromEntries(kept.map(([key, edit]) => [key, edit.to])) };
}

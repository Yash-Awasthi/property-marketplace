import { Readable } from "node:stream";
import { AppError } from "./errors.ts";

type Holder = Record<string, unknown>;
/** Fields or a list of them, and not the bytes of a file. */
const holds = (value: unknown): value is Holder =>
  value !== null && typeof value === "object" && !ArrayBuffer.isView(value) && !(value instanceof Readable);

/**
 * The database keeps no null character, and no half of a character pair inside JSON. A field with the first is
 * refused. A half comes from a phone that cut an emoji in two, so it becomes the sign for an unknown character.
 */
export function keepable(input: unknown): void {
  if (!holds(input)) return;
  const refuse = (path: string) => {
    throw new AppError("BAD_REQUEST", {
      fields: { [path]: "This text has a character that cannot be kept" },
      problems: { [path]: { code: "wrong" } },
    });
  };
  // A list and not a function that calls itself, because a sender chooses how deep the fields go.
  const open: [Holder, string][] = [[input, ""]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [holder, path] = next;
    for (const [name, value] of Object.entries(holder)) {
      const here = path ? `${path}.${name}` : name;
      if (name.includes("\0")) refuse(path || "name");
      if (typeof value === "string") {
        if (value.includes("\0")) refuse(here);
        if (!value.isWellFormed()) holder[name] = value.toWellFormed();
      } else if (holds(value)) open.push([value, here]);
    }
  }
}

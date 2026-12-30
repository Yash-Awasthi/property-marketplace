/** The part of docs/engineering/partner-interface.md that is made from the shapes of the code. */
import { z } from "zod";
import { EVENTS, PAUSES } from "../../partner-events.ts";
import { settings } from "../../settings.ts";
import { SHAPES } from "./interface.ts";

interface Schema {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: Schema[];
  oneOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
}

const variants = (schema: Schema) => schema.anyOf ?? schema.oneOf;

function kind(schema: Schema): string {
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" or ");
  const any = variants(schema);
  if (any) return [...new Set(any.map(kind))].join(" or ");
  if (schema.type === "array") return `list of ${kind(schema.items ?? {})}`;
  return [schema.type ?? "any"].flat().join(" or ");
}

function fields(schema: Schema, depth: number): string[] {
  if (schema.items) return fields(schema.items, depth);
  const any = variants(schema)?.filter((one) => one.type !== "null");
  if (any) {
    const objects = any.filter((one) => one.properties || variants(one));
    if (objects.length === 1) return fields(objects[0]!, depth);
    return objects.flatMap((one, at) => [`${"  ".repeat(depth)}- form ${at + 1}:`, ...fields(one, depth + 1)]);
  }
  return Object.entries(schema.properties ?? {}).flatMap(([name, value]) => [
    `${"  ".repeat(depth)}- \`${name}\`${schema.required?.includes(name) ? " (required)" : ""}: ${kind(value)}`,
    ...fields(value, depth + 1),
  ]);
}

const read = (schema: z.ZodType, io: "input" | "output") =>
  fields(z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Schema, 0);

export function description(): string {
  const requests = SHAPES.flatMap((shape) => [
    `### ${shape.request}`,
    "",
    `The key needs the right \`${shape.right}\`.`,
    "",
    ...(shape.request === "POST /v1/partner/listings"
      ? [
          `\`publicPlace\` is \`"${settings.publicPlaceText}"\`. By sending it the seller agrees to these words: "${settings.publicPlaceWords[settings.publicPlaceText].en}"`,
          "",
        ]
      : []),
    ...("sends" in shape ? ["Send:", "", ...read(shape.sends, "input"), ""] : []),
    "Answer:",
    "",
    ...read(shape.answers, "output"),
    "",
  ]);
  return [
    ...requests,
    "### Events",
    "",
    `Kinds: ${EVENTS.map((name) => `\`${name}\``).join(", ")}.`,
    `Seconds of pause after each failed try: ${PAUSES.join(", ")}.`,
  ].join("\n");
}

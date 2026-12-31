interface Line {
  saveData?: boolean;
  effectiveType?: string;
}
/** Only some browsers say how fast the line is. */
export const line = (): Line | undefined => (navigator as { connection?: Line }).connection;

/** The reader saves data, or the line is so slow that nothing should cross it unasked. */
export const isThrifty = () => Boolean(line()?.saveData) || /2g/.test(line()?.effectiveType ?? "");

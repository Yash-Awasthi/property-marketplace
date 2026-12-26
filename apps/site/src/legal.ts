const FOLDER = "../../../docs/legal/";
const files = import.meta.glob<string>("../../../docs/legal/**/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** A text of docs/legal. They are part of the build, so the server needs no such folder. */
export const legalFile = (file: string) => files[FOLDER + file];

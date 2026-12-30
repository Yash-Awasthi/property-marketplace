import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES, type Language, SITE_URL } from "./site.ts";

export const DOCS = {
  privacy: { file: "privacy-notice.md", name: ["Privacy notice", "निजता सूचना"] },
  terms: { file: "terms-of-use.md", name: ["Terms of use", "उपयोग की शर्तें"] },
  grievance: { file: "grievance-policy.md", name: ["Complaints policy", "शिकायत नीति"] },
  ranking: { file: "listing-ranking-policy.md", name: ["How results are ordered", "नतीजों का क्रम"] },
  fair: { file: "fair-design.md", name: ["Fair design", "निष्पक्ष डिज़ाइन"] },
} as const;
export type Doc = keyof typeof DOCS;

/** The text of a file under docs/legal, or nothing when there is none. */
type Read = (file: string) => string | undefined;
interface Where {
  folder?: string;
  read?: Read;
  production?: boolean;
}

/** The mark of a draft, or a bracket still to be completed. A link's bracket is not one. */
const UNFINISHED = /do not publish|draft for lawyer|प्रकाशित न करें|\[[^\]]*\](?!\()/i;

const FOLDER = () => join(process.cwd(), "../../docs/legal");

const inFolder =
  (folder: string): Read =>
  (file) => {
    const path = join(folder, file);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  };

/** The text in the language asked for, or in English while there is no other. */
export function legalText(doc: Doc, lang: Language, { folder = FOLDER(), read = inFolder(folder) }: Where = {}) {
  const { file } = DOCS[doc];
  const translated = lang === "hi" ? read(`hi/${file}`) : undefined;
  const written: Language = translated === undefined ? "en" : "hi";
  const source = translated ?? read(file)!;
  return { source, written, draft: UNFINISHED.test(source) };
}

/**
 * Stops the build of a real site while a text is not final. A real site has an
 * https address, which the server also asks of production.
 */
export function checkLegalTexts({ folder, production = SITE_URL.startsWith("https:") }: Where = {}) {
  if (!production) return;
  const drafts = new Set<string>();
  for (const doc of Object.keys(DOCS) as Doc[]) {
    for (const lang of LANGUAGES) {
      const { written, draft } = legalText(doc, lang, { folder });
      if (draft) drafts.add(`${written === "en" ? "" : `${written}/`}${DOCS[doc].file}`);
    }
  }
  if (drafts.size) {
    throw new Error(
      `These legal texts in docs/legal still hold a draft mark or an empty bracket: ${[...drafts].join(", ")}`,
    );
  }
}

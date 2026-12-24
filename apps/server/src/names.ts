const DEVANAGARI: Record<string, string> = {
  क: "k",
  ख: "k",
  ग: "g",
  घ: "g",
  ङ: "n",
  च: "c",
  छ: "c",
  ज: "j",
  झ: "j",
  ञ: "n",
  ट: "t",
  ठ: "t",
  ड: "d",
  ढ: "d",
  ण: "n",
  त: "t",
  थ: "t",
  द: "d",
  ध: "d",
  न: "n",
  प: "p",
  फ: "f",
  ब: "b",
  भ: "b",
  म: "m",
  र: "r",
  ल: "l",
  ळ: "l",
  व: "v",
  श: "s",
  ष: "s",
  स: "s",
  "ृ": "r",
  ऋ: "r",
  "ँ": "n",
};

/** Hindi digits to 0-9, and one form for letters that can be written two ways. */
export const plain = (text: string) =>
  text.normalize("NFKC").replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966));

/**
 * The consonants a name is built on, so that "Shankar Nagar", "Shankarnagar"
 * and "शंकर नगर" all give "snkrngr".
 */
export function soundKey(name: string): string {
  const latin = plain(name)
    .toLowerCase()
    // NFKC splits these letters into a base and a dot. Both are written with r in English.
    .replace(/[डढ]\u093c/g, "र")
    .replace(/\u0902(?=[पफबभम])/g, "म")
    .replace(/\u0902/g, "न")
    .replace(/[\u0900-\u097f]/g, (letter) => DEVANAGARI[letter] ?? "")
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f")
    .replace(/chh?/g, "C")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/[cq]/g, "k")
    .replace(/C/g, "c")
    .replace(/x/g, "ks")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/[aeiouyh]/g, "");
  return latin.replace(/([a-z])\1+/g, "$1");
}

/** "48 / 1", "४८/१" and "048-1" are the same survey number. */
export const numberKey = (value: string) =>
  plain(value)
    .toUpperCase()
    .replace(/[\\\-–—]/g, "/")
    .replace(/[^A-Z0-9/\u0900-\u097F]/g, "")
    .replace(/(^|\/)0+(?=\d)/g, "$1");

/** Building names keep their numbers and lose words that people add or leave out. */
export const buildingKey = (value: string) =>
  soundKey(plain(value).replace(/\b(apartments?|apts?|residency|society|building|tower|phase|the)\b/gi, " "));

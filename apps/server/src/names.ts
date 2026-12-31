const DEVANAGARI: Record<string, string> = {
  क: "k",
  ख: "k",
  ग: "g",
  घ: "g",
  ङ: "n",
  च: "ch",
  छ: "ch",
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

/** Hindi digits to 0-9, one form for letters that can be written two ways, and no marks without a width inside a word. */
export const plain = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966));

/**
 * The consonants a name is built on, so that "Shankar Nagar", "Shankarnagar"
 * and "शंकर नगर" all give "snkrngr".
 */
export function soundKey(name: string): string {
  const latin = plain(name)
    .toLowerCase()
    // NFKC splits these letters into a base and a dot. Both are written with r in English.
    .replace(/[डढ]\u093c/g, "र")
    .replace(/[\u0901\u0902](?=[पफबभम])/g, "म")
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

/**
 * Every sound a search should know a name by. The dotted letters of गुढ़ियारी are written with "r" or "d" in English, and
 * a village is a "gaon", "gaav" or "gao". `soundKey` stays as it is, because the keys of properties are made of it.
 */
export function soundsOf(name: string): string[] {
  const text = plain(name)
    .toLowerCase()
    .replace(/ग\u093e[\u0901\u0902]?व(?![\p{L}\p{M}])/gu, "गन")
    .replace(/g(?:aa?(?:on?|un|n?[vw])|oan)(?!\p{L})/gu, "gn");
  return [...new Set([text, text.replace(/([डढ])\u093c/g, "$1")].map(soundKey))].filter(Boolean);
}

const VOWELS: Record<string, string> = {
  अ: "a",
  आ: "a",
  इ: "i",
  ई: "i",
  उ: "u",
  ऊ: "u",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  ऑ: "o",
  ऍ: "e",
};

const MARKS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "i",
  "ु": "u",
  "ू": "u",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e",
  "ृ": "ri",
};

/** Hindi in Latin letters, vowels kept. A consonant at the end of a word has no "a". */
const inLatin = (text: string) =>
  text
    .replace(/[डढ]\u093c/g, "र")
    .replace(/\u093c/g, "")
    .replace(/[\u0901\u0902](?=[पफबभम])/g, "म")
    .replace(/\u0902/g, "न")
    .replace(/([क-ह])(?=[क-ह\u0905-\u0914])/g, "$1a")
    .replace(/[\u0900-\u097f]/g, (letter) => {
      if (letter === "ह") return "h";
      if (letter === "य") return "y";
      return VOWELS[letter] ?? MARKS[letter] ?? DEVANAGARI[letter] ?? "";
    });

/** One spelling for a word of a name. */
const spelled = (word: string) =>
  inLatin(word)
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f")
    .replace(/chh?/g, "C")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/[cq]/g, "k")
    .replace(/C/g, "c")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/(?<=[b-df-gj-np-tv-z])h/g, "")
    .replace(/y$/, "i")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/([a-z])\1+/g, "$1");

const words = (text: string) =>
  plain(text)
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .map(spelled)
    .filter(Boolean);

/** Words that people add to a name or leave out. */
const USUAL = new Set(
  words(`apartment apartments apt apts residency society building tower phase the road rd street lane marg gali
    अपार्टमेंट अपार्टमेंट्स रेसिडेंसी रेज़िडेंसी सोसाइटी बिल्डिंग टावर टॉवर फेज रोड गली मार्ग`),
);

const telling = (all: string[]) => {
  const rest = all.filter((word) => !USUAL.has(word));
  // "Om Residency" without its usual word would say too little.
  return rest.join("").length < 3 ? all : rest;
};

/** The name of a building or street as far as it tells one from another. */
export const fullName = (value: string) => telling(words(value)).join("");

/** Numbers and single letters, such as "Block B" or "Sector 2", tell places apart however long the name is. */
const marks = (value: string) =>
  telling(words(value))
    .flatMap((word) => (word.length === 1 ? [word] : (word.match(/\d+/g) ?? [])))
    .join(" ");

/** Equal, or one letter apart in a long name, as "Shankar" and "Shanker" are. */
export function oneName(a: string, b: string): boolean {
  const [short, long] = [fullName(a), fullName(b)].sort((x, y) => x.length - y.length) as [string, string];
  if (short === long) return true;
  if (short.length < 6 || long.length - short.length > 1 || marks(a) !== marks(b)) return false;
  let at = 0;
  while (short[at] === long[at]) at++;
  return short.slice(at + (short.length === long.length ? 1 : 0)) === long.slice(at + 1);
}

const UNIT_WORDS =
  /(?<![a-z])(flat|shop|unit|door|office|house|apartment|apt|number|no)(?![a-z])|फ\u093c?्लैट|दुकान|नंबर|नम्बर|मकान|नं/gi;

/**
 * "Flat A-101", "A 101" and tower A with 101 are one number. A tower that is a number
 * stays a part of its own, or 2 with 101 would read as 2101. For the same reason a mark between
 * two numbers stays: 10/12 is not 1012.
 */
export function unitOf(tower: string, unit: string): { tower: string; unit: string } {
  const key = towerKey(tower);
  const block = /\d/.test(key) ? "" : key;
  const own = (numberKey(plain(unit).replace(UNIT_WORDS, " ")) || numberKey(unit))
    .replace(/(?<!\d)\/|\/(?!\d)/g, "")
    .replace(/(^|\D)0+(?=\d)/g, "$1");
  return { tower: block ? "" : key, unit: own.startsWith(block) ? own : block + own };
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

/** "Tower A", "Block-A" and "A" are one tower. */
export const towerKey = (value: string) =>
  numberKey(plain(value).replace(/\b(tower|block|wing|building|bldg)\b|टावर|टॉवर|ब्लॉक|विंग/gi, " ")).replace(
    /^\/+|\/+$/g,
    "",
  );

/** "3rd floor" and "3" are one floor, and so are "ground" and "0". */
export function floorKey(value: string): string {
  const key = numberKey(plain(value).replace(/\bfloor\b|मंज़िल|मंजिल|तल/gi, " ")).replace(/(\d)(ST|ND|RD|TH)$/, "$1");
  return /^(G|GF|GROUND)$/.test(key) ? "0" : key;
}

const BEFORE_A_PLACE = /^(lane|street|road|rd|gali|galli|sector|ward|phase|line|nh|sh|गली|सड़क|रोड|मार्ग|सेक्टर|वार्ड|फेज)$/i;

/** Whether an address gives away the private number of a flat, such as "301, ABC Tower" or "A-301". */
export function namesUnit(address: string, unit: string): boolean {
  const key = numberKey(unit);
  if (!/\d/.test(key)) return false;
  const words = plain(address)
    .split(/[\s,;:()]+/)
    .filter(Boolean);
  return words.some((word, index) => {
    if (BEFORE_A_PLACE.test(words[index - 1] ?? "")) return false;
    const parts = key.length > 2 ? word.split(/[-/]/) : [];
    return [word, ...parts].some((part) => part && numberKey(part) === key);
  });
}

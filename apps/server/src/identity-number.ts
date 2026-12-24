/** What an Aadhaar number and card look like in text read from a file. */

const TIMES = [
  "0123456789",
  "1234067895",
  "2340178956",
  "3401289567",
  "4012395678",
  "5987604321",
  "6598710432",
  "7659821043",
  "8765932104",
  "9876543210",
];
const MOVED = [
  "0123456789",
  "1576283094",
  "5803796142",
  "8916043527",
  "9453126870",
  "4286573901",
  "2793806415",
  "7046913258",
];

/** The Verhoeff check that the last digit of an Aadhaar number satisfies. */
export function verhoeff(digits: string): boolean {
  let check = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    check = Number(TIMES[check]![Number(MOVED[i % 8]![digit])]);
  }
  return check === 0;
}

const plain = (text: string) => text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966));

// Not part of a longer run such as the 16 digit virtual ID, and not a phone number written with "+".
const TWELVE = /(?<![\d+])(?<!\d{4}[ -])[2-9]\d{3}([ -]?)\d{4}\1\d{4}(?![ -]?\d)/g;

export const hasAadhaarNumber = (text: string) =>
  [...plain(text).matchAll(TWELVE)].some(([found]) => verhoeff(found.replace(/\D/g, "")));

export const isMasked = (text: string) => /(?:[x*×]{4}[ -]?){2}\d{4}(?!\d)/i.test(plain(text));

const ONLY_ON_CARDS =
  /uidai|unique identification authority|मेरा आधार|विशिष्ट पहचान|आम आदमी का अधिकार|aam aadmi ka adhikar/i;

/**
 * Deeds name Aadhaar too, and "आधार" is an everyday Hindi word. Only a file sent as an identity card
 * may be judged by the word alone.
 */
export const isAadhaarCard = (text: string, sentAsIdentity: boolean) =>
  ONLY_ON_CARDS.test(text) ||
  (sentAsIdentity && (/aadhaa?r|आधार/i.test(text) || isMasked(text))) ||
  (isMasked(text) && /government of india|भारत सरकार/i.test(text));

import * as fc from "fast-check";
import { expect, test } from "vitest";
import { switches } from "../../src/settings.ts";
import { fileName, holdReason, namesGroup, publicTextProblems, textProblems } from "../../src/words.ts";

const hides = (text: string) => textProblems(text).includes("contact_details");

const mobile = fc
  .tuple(fc.constantFrom("6", "7", "8", "9"), fc.stringMatching(/^\d{9}$/))
  .map((parts) => parts.join(""));
/** Marks that people put between the digits so that a machine does not see the number. */
const mark = fc.constantFrom("", " ", "-", ".", " - ", "_", "/", "*", " . ", "--", "—", "|", "~");

test("a mobile number is found with any marks between its digits", async () => {
  await fc.assert(
    fc.property(
      mobile,
      fc.array(mark, { minLength: 9, maxLength: 9 }),
      fc.constantFrom("", "+91 ", "0", "91-"),
      (number, marks, code) => {
        const text = Array.from(number)
          .map((digit, index) => digit + (marks[index] ?? ""))
          .join("");
        expect(hides(`Call me ${code}${text} today`), text).toBe(true);
      },
    ),
    { numRuns: 500 },
  );
});

test("a mobile number is found in Hindi digits and with letters for zeros", async () => {
  await fc.assert(
    fc.property(mobile, (number) => {
      const hindi = Array.from(number)
        .map((digit) => String.fromCharCode(0x966 + Number(digit)))
        .join("");
      expect(hides(`फ़ोन ${hindi}`)).toBe(true);
      expect(hides(`no ${number.replaceAll("0", "O")} ok`)).toBe(true);
    }),
  );
});

test("numbers in words, doubled and tripled", () => {
  expect(hides("nine eight two six one two three four five six")).toBe(true);
  expect(hides("नौ आठ दो छह एक दो तीन चार पांच छह")).toBe(true);
  expect(hides("double 9 82612345")).toBe(true);
  expect(hides("triple 9 8261234")).toBe(true);
  expect(hides("ट्रिपल 9 8261234")).toBe(true);
  // One digit short of a number.
  expect(hides("double 9 8261234")).toBe(false);
  expect(hides("98oo612345")).toBe(true);
  expect(hides("9826O 12345")).toBe(true);
});

test("prices, sizes and places on the map are no numbers to call", () => {
  for (const text of [
    "Price ₹75,00,00,000 for the whole plot",
    "7,50,00,000 rupees",
    // Without its commas this would be a mobile number.
    "₹6,75,00,00,000",
    "₹75,00,00,000 or 80,00,00,000",
    "₹98,26,12,34,567",
    "81.62961, 21.25141",
    "1200 sq ft, 3 BHK, 2 floors",
    "Built in 2019, 45 lakh",
    "Khasra 987/6 and 543/21",
    "5826123456",
    "982612345",
  ]) {
    expect(hides(text), text).toBe(false);
  }
});

test("other ways to be reached", () => {
  for (const text of ["asha@example.in", "asha at gmail", "asha@okaxis", "www.site.in", "wa.me/abc", "व्हाट्सएप करें"]) {
    expect(hides(text), text).toBe(true);
  }
});

test("a group in the name of a place is no wish about people", () => {
  expect(textProblems("Only 2 km from Brahmin Para")).toEqual([]);
  expect(textProblems("Only 2 km from Brahmin   Para")).toEqual([]);
  expect(textProblems("Only Brahmin family")).toContain("caste_preference");
  expect(namesGroup("Brahmin")).toBe(true);
  expect(namesGroup("near  Brahmin -- Para")).toBe(false);
  expect(namesGroup("Shankar Nagar")).toBe(false);
});

test("a wish about families is told apart from one about a caste", () => {
  expect(textProblems("Families only")).toEqual(["marital_preference"]);
  expect(textProblems("सिर्फ परिवार")).toEqual(["marital_preference"]);
  expect(textProblems("Rajput family only")).toEqual(["caste_preference", "group_preference"]);
});

test("a promise about the title is found in any sentence", () => {
  expect(textProblems("Close to the school. Clear title guaranteed. Good road.")).toEqual(["title_promise"]);
  expect(textProblems("कोई विवाद नहीं")).toEqual(["title_promise"]);
  expect(textProblems("Close to the school.")).toEqual([]);
});

test("a group whose switch is off is not looked for", () => {
  switches.wordsCaste = false;
  try {
    expect(textProblems("Only Brahmin family")).toEqual([]);
    expect(namesGroup("Brahmin")).toBe(false);
    expect(namesGroup("Muslim")).toBe(true);
  } finally {
    switches.wordsCaste = true;
  }
});

test("several texts at once, with those that are missing", () => {
  expect(publicTextProblems({ name: "Asha", note: null, reply: undefined, label: "Call 9826123456" })).toEqual({
    name: [],
    note: [],
    reply: [],
    label: ["contact_details"],
  });
});

test("a number sent in pieces is held with its last piece", () => {
  expect(holdReason("98261")).toBeNull();
  expect(holdReason("23456", ["98261"])).toBe("split_number");
  expect(holdReason("456", ["9826", "123"])).toBe("split_number");
  expect(holdReason("456 is last", ["my number 9826", "ok", "and then 123"])).toBe("split_number");
  // A price is no piece, and neither is a word after the pieces.
  expect(holdReason("45000", ["98261"])).toBeNull();
  expect(holdReason("thank you", ["98261", "23456"])).toBeNull();
  expect(holdReason("23456 rooms", ["98261"])).toBeNull();
  expect(holdReason("9826123456")).toBe("contact");
});

test("a link to this site is fine, and one that only looks like it is not", () => {
  expect(holdReason(`See ${process.env.SITE_URL ?? "http://localhost:4310"}/en/property/1`)).toBeNull();
  expect(holdReason("See https://localhost:4310.evil.example.com/a")).toBe("contact");
  expect(holdReason("follow me on instagram id asha")).toBe("contact");
  expect(holdReason("Is it on Facebook too?")).toBeNull();
});

test("a wish to go on elsewhere is held", () => {
  expect(holdReason("Let us settle outside the app")).toBe("leaving");
  expect(holdReason("send me your number")).toBe("leaving");
  expect(holdReason("I have another plot, not listed here")).toBe("unlisted");
  expect(holdReason("Is there parking outside the site?")).toBeNull();
});

test("a file whose name holds a number loses the name and keeps its kind", () => {
  expect(fileName("Sale deed.pdf")).toBe("Sale deed.pdf");
  expect(fileName("call 9826123456.pdf")).toBe("file.pdf");
  expect(fileName("9826123456.tar.gz")).toBe("file.gz");
  expect(fileName("9826123456")).toBe("file");
});

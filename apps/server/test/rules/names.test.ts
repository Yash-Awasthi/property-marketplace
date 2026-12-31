import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  buildingKey,
  floorKey,
  fullName,
  namesUnit,
  numberKey,
  oneName,
  soundKey,
  soundsOf,
  towerKey,
  unitOf,
} from "../../src/names.ts";

test("a name sounds the same in both languages and with every doubled letter", () => {
  for (const name of ["Shankar Nagar", "Shankarnagar", "शंकर नगर", "SHANKKKAR  NAGAR"]) {
    expect(soundKey(name), name).toBe("snkrngr");
  }
  expect(soundKey("Pattta")).toBe("pt");
  expect(soundKey("अआइ")).toBe("");
});

test("every way to write the word for a village is one, and a name that begins like it is not", () => {
  for (const name of ["Naya Gaon", "Nayagaon", "Naya Gaav", "Naya Goan", "नया गांव", "नया गाँव", "नयागाव"]) {
    expect(soundsOf(name), name).toContain("ngn");
  }
  expect(soundsOf("Gavaskar")).toEqual(["gvskr"]);
  expect(soundsOf("गावस्कर")).toEqual(["gvskr"]);
  expect(soundsOf("आई")).toEqual([]);
  // The dotted letter is written with r or with d in English.
  expect(soundsOf("गुढ़ियारी")).toEqual(["gr", "gdr"]);
});

test("the whole name in Latin letters", () => {
  expect(fullName("पहाड़ी")).toBe("pahari");
  expect(fullName("Pahari")).toBe("pahari");
  expect(fullName("गुढ़ियारी")).toBe("guriyari");
  expect(fullName("Chandan")).toBe("candan");
  expect(fullName("Chhaya")).toBe("caya");
  expect(fullName("Yash Vihary")).toBe("yasvihari");
  expect(fullName("Attta")).toBe("ata");
  // The words that people add are left out, unless nothing much is left.
  expect(fullName("Shankar Apartment, Lane 4")).toBe("sankar4");
  expect(fullName("Om Residency")).toBe("omresidensi");
});

test("one letter apart in a long name is one name, but another number never is", () => {
  expect(oneName("Shankar", "Shanker")).toBe(true);
  expect(oneName("Shankar", "Shankarr Society")).toBe(true);
  expect(oneName("Shankar", "Shankara")).toBe(true);
  expect(oneName("Shankar", "Shandir")).toBe(false);
  expect(oneName("Shankar", "Shakkir")).toBe(false);
  expect(oneName("Sunrise 12", "Sunrise 13")).toBe(false);
  expect(oneName("Sunrise A", "Sunrise B")).toBe(false);
  // Short names differ by one letter all the time.
  expect(oneName("Rama", "Ramu")).toBe(false);
});

test("a name is one with itself, and the order does not matter", async () => {
  const name = fc.stringMatching(/^[a-z]{0,9}( [a-z0-9]{1,6}){0,2}$/);
  await fc.assert(
    fc.property(name, name, (a, b) => {
      expect(oneName(a, a)).toBe(true);
      expect(oneName(a, b)).toBe(oneName(b, a));
    }),
  );
});

test("a survey number is the same however it is written", () => {
  for (const text of ["48/1", "48 / 1", "४८/१", "048-1", "48/001", "48\\1", "48–1"])
    expect(numberKey(text)).toBe("48/1");
  expect(numberKey("0048")).toBe("48");
  expect(numberKey("00")).toBe("0");
  expect(numberKey("100/20")).toBe("100/20");
  expect(numberKey("12-a")).toBe("12/A");
});

test("a flat and its tower are one number", () => {
  for (const [tower, unit] of [
    ["", "Flat A-101"],
    ["", "A 101"],
    ["Tower A", "101"],
    ["A", "A-101"],
    ["Block-A", "Flat no. 101"],
    ["", "A-0101"],
  ] as const) {
    expect(unitOf(tower, unit), `${tower}, ${unit}`).toEqual({ tower: "", unit: "A101" });
  }
  expect(unitOf("2", "101")).toEqual({ tower: "2", unit: "101" });
  expect(unitOf("", "B0010")).toEqual({ tower: "", unit: "B10" });
  expect(unitOf("", "007")).toEqual({ tower: "", unit: "7" });
  expect(unitOf("", "10/12")).toEqual({ tower: "", unit: "10/12" });
  // A flat that is called nothing but a flat keeps its word.
  expect(unitOf("", "Shop").unit).toBe("SHOP");
});

test("buildings, towers and floors without the words around them", () => {
  for (const name of ["Shankar Apartment", "Shankar Apartments", "Shankar Apt", "Shankar Apts", "The Shankar Tower"]) {
    expect(buildingKey(name), name).toBe("snkr");
  }
  expect(towerKey("Block-A")).toBe("A");
  expect(towerKey("टावर 2")).toBe("2");
  for (const [text, floor] of [
    ["3rd floor", "3"],
    ["1st", "1"],
    ["2ND", "2"],
    ["4th", "4"],
    ["तीसरी मंज़िल 3", "तीसरी3"],
    ["1st A", "1STA"],
    ["G", "0"],
    ["Ground floor", "0"],
    ["Upper Ground", "UPPERGROUND"],
    ["Ground 2", "GROUND2"],
  ] as const) {
    expect(floorKey(text), text).toBe(floor);
  }
});

test("an address that gives the number of the flat away", () => {
  expect(namesUnit("301, ABC Tower, Raipur", "301")).toBe(true);
  expect(namesUnit("ABC Tower,A-301", "301")).toBe(true);
  expect(namesUnit("ABC Tower (301)", "0301")).toBe(true);
  expect(namesUnit("Lane 301, ABC Tower", "301")).toBe(false);
  expect(namesUnit("वार्ड 301, रायपुर", "301")).toBe(false);
  expect(namesUnit("1301 ABC Tower", "301")).toBe(false);
  // Two digits stand in too many other numbers.
  expect(namesUnit("Plot 12-4, Raipur", "12")).toBe(false);
  expect(namesUnit("12, ABC Tower", "12")).toBe(true);
  expect(namesUnit("Plot A, Raipur", "A")).toBe(false);
  expect(namesUnit("", "301")).toBe(false);
});

import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  districtName,
  homeName,
  idAtEnd,
  type Kind,
  kindFor,
  PLACE_KINDS,
  placeHeading,
  placeKind,
  placeName,
  placePath,
  propertyPath,
} from "./paths";

test("a flat without a bedroom is a studio, and one whose bedrooms are not known is not", () => {
  const flat = { type: "flat", areaSqft: 400 };
  expect(homeName("en", { ...flat, bedrooms: 0 }, "Shankar Nagar")).toBe("Studio flat in Shankar Nagar");
  expect(homeName("en", { ...flat, bedrooms: null }, "Shankar Nagar")).toBe("Flat in Shankar Nagar");
  expect(homeName("en", { ...flat, bedrooms: 2 }, "Shankar Nagar")).toBe("2 BHK flat in Shankar Nagar");
});

const ID = "0a1b2c3d-0000-4000-8000-00000000000f";

test("an address in words ends with the id, and says nothing twice", () => {
  const home = { id: ID, type: "home", nameEn: "Shankar Nagar", district: "Raipur" };
  expect(propertyPath("en", home)).toBe(`/en/property/house-shankar-nagar-raipur-${ID}`);
  expect(propertyPath("hi", { ...home, nameEn: "Raipur" })).toBe(`/hi/property/house-raipur-${ID}`);
  expect(propertyPath("en", { ...home, type: "castle", nameEn: "Ā b/c (नगर)", district: "" })).toBe(
    `/en/property/a-b-c-${ID}`,
  );
  expect(propertyPath("en", { id: ID, type: "castle", nameEn: "नगर" })).toBe(`/en/property/${ID}`);
  expect(placePath("en", "commercial_unit", "rent", home)).toBe(
    `/en/in/shops-and-offices-for-rent/shankar-nagar-raipur-${ID}`,
  );
});

test("the id is read from the end of an address only", () => {
  expect(idAtEnd(`house-raipur-${ID.toUpperCase()}`)).toBe(ID);
  expect(idAtEnd(ID)).toBe(ID);
  for (const wrong of ["", "house-raipur", `${ID}-house`, `x${ID}`, ID.slice(1), `${ID}/`]) {
    expect(idAtEnd(wrong), wrong).toBeUndefined();
  }
});

test("any name gives an address that leads back to its property", () =>
  fc.assert(
    fc.property(fc.string({ unit: "binary" }), fc.string(), fc.uuid(), (nameEn, district, id) => {
      const path = propertyPath("en", { id, type: "flat", nameEn, district });
      expect(path).toMatch(/^\/en\/property\/[a-z0-9-]+$/);
      expect(path).not.toContain("--");
      expect(idAtEnd(path.split("/").at(-1)!)).toBe(id);
    }),
  ));

test("every kind of place page is found again by its address", () => {
  for (const type of Object.keys(PLACE_KINDS) as Kind[]) {
    for (const intent of ["sale", "rent"] as const) {
      const [, , , part] = placePath("en", type, intent, { id: ID, nameEn: "Raipur" }).split("/");
      expect(placeKind(part!)).toEqual({ type, intent });
    }
  }
  for (const wrong of [
    "",
    "flats",
    "flats-for-",
    "flats-for-lease",
    "castles-for-sale",
    "xflats-for-sale",
    "flats-for-sale-x",
  ]) {
    expect(placeKind(wrong), wrong).toBeUndefined();
  }
});

test("a place is named in the language of the page, with its city or its district once", () => {
  const place = { nameEn: "Shankar Nagar", nameHi: "शंकर नगर", district: "Raipur", districtHi: "रायपुर" };
  expect(placeName("en", place)).toBe("Shankar Nagar, Raipur");
  expect(placeName("hi", place)).toBe("शंकर नगर, रायपुर");
  expect(placeName("hi", { ...place, nameHi: null, districtHi: null })).toBe("Shankar Nagar, Raipur");
  expect(placeName("en", { ...place, nameEn: "Raipur" })).toBe("Raipur");
  expect(placeName("hi", { ...place, nameEn: "Raipur", nameHi: "रायपुर" })).toBe("रायपुर");
  expect(placeName("en", { ...place, cityEn: "Bhilai", cityHi: "भिलाई" })).toBe("Shankar Nagar, Bhilai");
  expect(placeName("hi", { ...place, cityEn: "Bhilai", cityHi: "भिलाई" })).toBe("शंकर नगर, भिलाई");
  expect(placeName("hi", { ...place, cityEn: "Bhilai", cityHi: null })).toBe("शंकर नगर, Bhilai");
  expect(districtName("en", place)).toBe("Raipur");
  expect(districtName("hi", place)).toBe("रायपुर");
});

test("the heading of a place page", () => {
  const place = { nameEn: "Raipur", nameHi: "रायपुर", district: "Raipur" };
  expect(kindFor("en", "flat", "sale")).toBe("Flats for sale");
  expect(kindFor("hi", "flat", "sale")).toBe("बिक्री के लिए फ़्लैट");
  expect(kindFor("hi", "flat", "rent")).toBe("किराए के लिए फ़्लैट");
  expect(placeHeading("en", "plot", "rent", place)).toBe("Plots for rent in Raipur");
  expect(placeHeading("hi", "plot", "rent", place)).toBe("रायपुर में किराए के लिए प्लॉट");
  expect(placeHeading("hi", "plot", "sale", place)).toBe("रायपुर में बिक्री के लिए प्लॉट");
});

test("land is named by its size, and what is offered is said in both languages", () => {
  const flat = { type: "flat", areaSqft: 400, bedrooms: 2 };
  expect(homeName("en", { type: "plot", areaSqft: 1500 }, "Raipur", ["sale"])).toBe(
    "1,500 sq ft plot for sale in Raipur",
  );
  expect(homeName("en", { type: "farmland", areaSqft: 87_120 }, "Arang")).toBe("2 acre farmland in Arang");
  expect(homeName("en", flat, "Raipur", ["sale", "rent"])).toBe("2 BHK flat for sale and rent in Raipur");
  expect(homeName("en", flat, "Raipur", ["rent"])).toBe("2 BHK flat for rent in Raipur");
  expect(homeName("hi", flat, "रायपुर", ["sale", "rent"])).toBe("रायपुर में बिक्री और किराए के लिए 2 BHK फ़्लैट");
  expect(homeName("hi", flat, "रायपुर", ["sale"])).toBe("रायपुर में बिक्री के लिए 2 BHK फ़्लैट");
  expect(homeName("hi", flat, "रायपुर", ["rent"])).toBe("रायपुर में किराए के लिए 2 BHK फ़्लैट");
  expect(homeName("hi", { ...flat, bedrooms: 0 }, "रायपुर")).toBe("रायपुर में स्टूडियो फ़्लैट");
  // A home without bedrooms on record is no studio, and the letters of PG stay large.
  expect(homeName("en", { type: "home", areaSqft: 900, bedrooms: 0 }, "Raipur")).toMatch(/^House in Raipur$/);
  expect(homeName("en", { type: "pg", areaSqft: 900, bedrooms: 4 }, "Raipur")).toMatch(/^4 BHK PG/);
});

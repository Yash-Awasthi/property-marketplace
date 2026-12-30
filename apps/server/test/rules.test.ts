import { expect, test } from "vitest";
import { AppError, ERROR_CODES } from "../src/errors.ts";
import { areaSqft, contains, isSimple, metresBetween, type Point } from "../src/geo.ts";
import { buildingKey, numberKey, soundKey, soundsOf } from "../src/names.ts";
import { chhattisgarh } from "../src/seed.ts";
import { stateRules } from "../src/state-rules.ts";
import { DIRECT, noticeText, TEMPLATES } from "../src/templates.ts";
import { textProblems, warningFor } from "../src/words.ts";

test.each([
  ["Shankar Nagar", "Shankarnagar", "शंकर नगर", "Sankar Nagar"],
  ["Telibandha", "Teli Bandha", "तेलीबांधा", "Telibanda"],
  ["Devendra Nagar", "Devendranagar", "देवेंद्र नगर", "Dewendra Nagar"],
  ["Tatibandh", "Tati Bandh", "टाटीबंध", "Tatibandha"],
  ["Raipur", "RAIPUR", "रायपुर", "Raypur"],
  ["Civil Lines", "civil  lines", "सिविल लाइन्स", "Civil-Lines"],
  ["Raigarh", "Raygarh", "रायगढ़", "Raigadh".replace("dh", "rh")],
  ["Ambikapur", "Ambika Pur", "अंबिकापुर", "Ambikapoor"],
  ["Amlidih", "Amli Dih", "अमलीडीह", "Amlidi"],
  ["Champa", "Chaampa", "चाँपा", "चांपा"],
  ["Chhattisgarh", "Chattisgarh", "छत्तीसगढ़"],
])("%s is the same place however it is spelled", (...names) => {
  expect(new Set(names.map(soundKey)).size).toBe(1);
});

test.each([
  ["गुढ़ियारी", "Gudhiyari", "Gudiyari"],
  ["पचपेड़ी नाका", "Pachpedi Naka", "Pachperi Naka"],
  ["भाटागांव", "Bhatagaon", "Bhatagao", "Bhatagaav", "भाटागाँव"],
  ["रायगढ़", "Raigarh", "Raigad"],
])("a search knows %s by each of its spellings", (hindi, ...spellings) => {
  for (const name of spellings)
    expect(
      soundsOf(hindi).some((sound) => soundsOf(name).includes(sound)),
      name,
    ).toBe(true);
});

test("different places keep different sounds", () => {
  expect(new Set(["Mowa", "Kota", "Pandri", "Shankar Nagar", "Sunder Nagar"].map(soundKey)).size).toBe(5);
});

test("survey numbers written differently are equal, and different ones are not", () => {
  for (const same of ["48 / 1", "४८/१", "048-1", "48\\1"]) expect(numberKey(same)).toBe("48/1");
  expect(numberKey("481")).not.toBe(numberKey("48/1"));
  expect(numberKey("48/10")).not.toBe(numberKey("48/1"));
});

test("building names ignore words people add or drop", () => {
  expect(buildingKey("Maruti Residency")).toBe(buildingKey("maruti"));
  expect(buildingKey("Tower 2")).not.toBe(buildingKey("Tower 3"));
});

const square: Point[] = [
  [81.6296, 21.2514],
  [81.6306, 21.2514],
  [81.6306, 21.2524],
  [81.6296, 21.2524],
];

test("areas, distances and shapes are measured correctly", () => {
  // 0.001 degree is 111.19 m north and 103.63 m east at this latitude.
  expect(areaSqft(square) / (111.19 * 103.63 * 10.7639)).toBeCloseTo(1, 2);
  expect(metresBetween([81.6296, 21.2514], [81.6296, 21.2604])).toBeCloseTo(1000.75, 0);
  expect(contains(square, [81.63, 21.252])).toBe(true);
  expect(contains(square, [81.64, 21.252])).toBe(false);
  expect(isSimple(square)).toBe(true);
  expect(isSimple([square[0]!, square[2]!, square[1]!, square[3]!])).toBe(false);
});

test.each([
  ["Call me on 98765 43210", "contact_details"],
  ["फ़ोन ९८७६५४३२१०", "contact_details"],
  ["mail raj@example.com", "contact_details"],
  ["Only for Hindu family", "group_preference"],
  ["Muslims not allowed", "group_preference"],
  ["सिर्फ हिंदू", "group_preference"],
])("%s goes to review", (text, problem) => {
  expect(textProblems(text)).toContain(problem);
});

test("ordinary text passes", () => {
  for (const text of [
    "Built in 2015, 1450 sq ft, price 4500000, near Hindu temple and mosque.",
    "Khasra 48/1, 21.25141, 81.62961. No brokerage.",
    "घर तीसरी मंज़िल पर है। मंदिर और मस्जिद पास हैं।",
  ]) {
    expect(textProblems(text)).toEqual([]);
  }
});

test.each([
  ["Pay 500 for gate pass first", "fee_before_visit"],
  ["पहले गेट पास का पैसा भेजो", "fee_before_visit"],
  ["Tell me the OTP you got", "one_time_code"],
  ["scan this QR and get money", "qr_payment"],
  ["message me at 9876543210", "leaving_site"],
])("the message %s carries a warning", (text, warning) => {
  expect(warningFor(text)).toBe(warning);
});

test("a normal message carries no warning", () => {
  expect(warningFor("Is the flat still available? Can I visit on Sunday at 11?")).toBeNull();
});

const HINDI = /[\u0900-\u097F]/;

test("every refusal and notice has a text in both languages", () => {
  const values = { extra: { months: 3, sqft: 2178 } };
  for (const code of ERROR_CODES) {
    const error = new AppError(code, values);
    expect(error.text("en"), code).not.toMatch(/[\u0900-\u097F{}]|NaN/);
    expect(error.text("hi"), code).toMatch(HINDI);
    expect(error.text("hi"), code).not.toMatch(/[{}]|NaN/);
  }
  for (const name of TEMPLATES) {
    expect(noticeText(name, "en"), name).not.toMatch(HINDI);
    expect(noticeText(name, "hi"), name).toMatch(HINDI);
  }
  expect([...DIRECT].filter((name) => !TEMPLATES.includes(name))).toEqual([]);
});

test("a limit set by law is shown as the rule set has it", () => {
  const deposit = new AppError("DEPOSIT_TOO_HIGH", { extra: { months: 2 } });
  expect(deposit.message).toContain("2 months");
  expect(deposit.text("hi")).toContain("2 महीने");
  expect(new AppError("PLOT_TOO_SMALL", { extra: { sqft: 43_560 } }).message).toContain("43,560 sq ft");
});

test("an older rule set gets the first values of the newer fields", () => {
  const { landChecks, brokerWithoutRera, boundaryNeeded, officialLinks, registrationFormat, ...older } = chhattisgarh;
  expect(stateRules.parse(older)).toMatchObject({
    landChecks: "both",
    brokerWithoutRera: [],
    boundaryNeeded: [],
    officialLinks: [],
    registrationFormat: { agent: null, project: null },
  });
  expect(stateRules.safeParse({ ...older, registrationFormat: { agent: "(", project: null } }).success).toBe(false);
});

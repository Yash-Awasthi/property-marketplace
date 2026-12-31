import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Beds } from "@/app/[lang]/property/[id]/beds";
import { Costs } from "@/app/[lang]/property/[id]/costs";
import { Facts, KeyFacts } from "@/app/[lang]/property/[id]/facts";
import { type LocalPrices, PricePlace } from "@/app/[lang]/property/[id]/price-place";
import { SellerRow } from "@/app/[lang]/property/[id]/seller-row";
import type { PageData, ShownSeller } from "@/app/[lang]/property/[id]/shown";
import { PriceLine } from "@/components/price-line";

// These parts are made on the server and hold the sums a buyer decides by. Every sum here was worked out by hand.

const RUPEE = 100;
const LAKH = 100_000 * RUPEE;

const seller = (some: Partial<ShownSeller> = {}): ShownSeller => ({
  offerId: "offer",
  sellerId: "seller",
  name: "Ravi",
  role: "owner",
  intent: "sale",
  pricePaise: 45 * LAKH,
  depositPaise: null,
  maintenancePaise: null,
  brokeragePaise: 0,
  availableFrom: null,
  noticePeriodDays: null,
  lockInMonths: null,
  yearlyIncreasePercent: null,
  description: "",
  updatedAt: "2026-01-15T10:00:00.000Z",
  availabilityConfirmedAt: null,
  checks: [],
  authority: [],
  papers: [],
  ...some,
});

const RULES = {
  stampDutyPercent: { standard: 5, women: 4 },
  registrationPercent: 4,
  papers: [
    { kind: "title", en: "Registered deed", hi: "रजिस्ट्री" },
    { kind: "tax", en: "Tax receipt", hi: "कर की रसीद" },
    { kind: "map", en: "Site map", hi: "नक्शा" },
  ],
};
const property = (some: object = {}) =>
  ({
    id: "property",
    type: "home",
    typedAddress: "House 5",
    areaSqft: 900,
    bedrooms: 2,
    details: {},
    identity: {},
    boundaryGeojson: null,
    rules: RULES,
    sellers: [],
    ...some,
  }) as unknown as PageData;

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
const draw = (part: ReactNode) => renderToStaticMarkup(part);
const text = (part: ReactNode) => plain(draw(part));
/** The names and values of a list of facts, without the small words under a name. */
const terms = (part: ReactNode) =>
  Object.fromEntries(
    [...draw(part).matchAll(/<dt[^>]*>(.*?)<\/dt>\s*<dd[^>]*>(.*?)<\/dd>/gs)].map(([, name, value]) => [
      plain(name!.replace(/<small.*?<\/small>/gs, "")),
      plain(value!),
    ]),
  );

describe("what buying costs", () => {
  const costs = (some?: Partial<ShownSeller>, more?: object) => (
    <Costs seller={seller(some)} property={property(more)} lang="en" open={false} />
  );

  test("the taxes of the state are shares of the price, and the total is about their sum", () => {
    expect(terms(costs())).toEqual({
      Price: "₹45,00,000",
      "Stamp duty 5% (4% for women)": "₹2,25,000",
      "Registration fee 4%": "₹1,80,000",
      "No brokerage, says the seller": "None",
    });
    // 49,05,000, to the nearest ten thousand
    expect(text(costs())).toContain("With taxes and brokerage, about ₹49.1 lakh");
  });

  test("a total that leaves something out is rounded down and says so", () => {
    expect(text(costs({ brokeragePaise: null }))).toContain("All costs: at least ₹49 lakh");
    expect(terms(costs({ brokeragePaise: null })).Brokerage).toBe("Not given");
    expect(text(costs({ brokeragePaise: null }))).toContain("Brokerage you pay: not stated, ask first");
  });

  test("a tax the state's rules do not give is not counted as nothing", () => {
    const more = { rules: { ...RULES, stampDutyPercent: null, registrationPercent: null } };
    expect(terms(costs({}, more))).toMatchObject({
      "Stamp duty": "Not known here. Ask at the registry.",
      "Registration fee": "Not known here. Ask at the registry.",
    });
    expect(text(costs({}, more))).toContain("All costs: at least ₹45 lakh");
    expect(text(costs({}, { rules: null }))).toContain("All costs: at least ₹45 lakh");
  });

  test("a registration fee of nothing is a known fee", () => {
    const more = { rules: { ...RULES, registrationPercent: 0 } };
    expect(terms(costs({}, more))["Registration fee 0%"]).toBe("None");
    // 45,00,000 + 2,25,000 = 47,25,000, half a step, goes up
    expect(text(costs({}, more))).toContain("about ₹47.3 lakh");
  });

  test("monthly upkeep is shown and left out of the price of buying", () => {
    const kept = costs({ maintenancePaise: 2000 * RUPEE });
    expect(terms(kept)["Maintenance a month"]).toBe("₹2,000");
    expect(text(kept)).toContain("about ₹49.1 lakh");
  });

  test("without a price nothing is reckoned", () => {
    const none = costs({ pricePaise: null });
    expect(terms(none).Price).toBe("Not given");
    expect(text(none)).toContain("All costs");
    expect(text(none)).not.toMatch(/NaN|₹0|at least/);
  });
});

describe("what renting costs", () => {
  const rent = { intent: "rent", pricePaise: 15_000 * RUPEE, depositPaise: 30_000 * RUPEE } as const;
  const costs = (some?: Partial<ShownSeller>, more?: object) => (
    <Costs seller={seller({ ...rent, ...some })} property={property(more)} lang="en" open={false} />
  );

  test("the first month, the deposit, upkeep and brokerage are due on moving in", () => {
    const all = costs({ maintenancePaise: 1500 * RUPEE, brokeragePaise: 7500 * RUPEE });
    expect(text(all)).toContain("To move in: ₹54,000");
    expect(terms(all)).toMatchObject({ "First month": "₹15,000", Deposit: "₹30,000", Brokerage: "₹7,500" });
  });

  test("a gap makes it at least that much", () => {
    expect(text(costs())).toContain("To move in, at least: ₹45,000");
    expect(terms(costs())).toMatchObject({ "Maintenance a month": "Not given", "Notice period": "Not given" });
  });

  test("a rent has no taxes of a sale", () => {
    expect(Object.keys(terms(costs())).join()).not.toMatch(/Stamp|Registration/);
  });

  test("a shop also says how long one is bound and how the rent grows", () => {
    const shop = { type: "commercial_unit" };
    expect(terms(costs({ lockInMonths: 36, yearlyIncreasePercent: 5 }, shop))).toMatchObject({
      "Lock-in period": "36 months",
      "Rent increase each year": "5%",
    });
    expect(terms(costs({}, shop))).toMatchObject({
      "Lock-in period": "Not given",
      "Rent increase each year": "Not given",
    });
    // Nothing at all is an answer too.
    expect(terms(costs({ lockInMonths: 0, yearlyIncreasePercent: 0 }, shop))).toMatchObject({
      "Lock-in period": "0 months",
      "Rent increase each year": "0%",
    });
    expect(terms(costs())).not.toHaveProperty("Lock-in period");
  });
});

describe("beds", () => {
  const room = (freeBeds: number) => ({
    sharing: 2,
    pricePaise: 6000 * RUPEE,
    depositPaise: 12_000 * RUPEE,
    freeBeds,
  });
  const beds = (some: Partial<ShownSeller>) =>
    text(<Beds seller={seller({ intent: "rent", pricePaise: 6000 * RUPEE, ...some })} lang="en" />);

  test("each kind of room has the price of one bed and what is free", () => {
    expect(beds({ rooms: [room(1)] })).toContain("₹6,000 a bed. Deposit ₹12,000. 1 bed free");
    expect(beds({ rooms: [room(3)] })).toContain("3 beds free");
    expect(beds({ rooms: [room(0)] })).toContain("No bed free");
  });

  test("a notice of no days is said, and one not given is not", () => {
    expect(beds({ rooms: [], noticePeriodDays: 0 })).toContain("Notice before leaving: 0 days.");
    expect(beds({ rooms: null })).not.toContain("Notice");
    expect(beds({ pricePaise: null })).toContain("Not given a bed");
  });
});

describe("facts", () => {
  const facts = (some: object, lang: "en" | "hi" = "en") => <Facts property={property(some)} lang={lang} />;

  test("land always shows its three questions, also without an answer", () => {
    expect(terms(facts({ type: "plot", bedrooms: null }))).toMatchObject({
      "Land use": "Not given",
      "Road access": "Not given",
      Boundary: "Not given",
    });
    expect(text(facts({ type: "plot" }))).toContain("Not given means no seller has said.");
    const known = { roadWidthFt: 30 };
    const boundary = { boundaryGeojson: { coordinates: [] } };
    expect(terms(facts({ type: "plot", details: known, ...boundary }))).toMatchObject({
      "Road access": "30 ft road",
      Boundary: "Drawn on the map",
    });
  });

  test("a seller who hides the exact place hides the boundary, and the page says that it is hidden", () => {
    expect(terms(facts({ type: "plot", exactPlace: false })).Boundary).toBe("Not shown");
  });

  test("no bedrooms is a studio for a flat and nothing for a house", () => {
    expect(terms(facts({ type: "flat", bedrooms: 0 })).Bedrooms).toBe("Studio");
    expect(terms(facts({ type: "home", bedrooms: 0 }))).not.toHaveProperty("Bedrooms");
    expect(terms(facts({ type: "flat", bedrooms: null }))).not.toHaveProperty("Bedrooms");
  });

  test("a home does not list what nobody asked, and a shop lists every gap", () => {
    expect(text(facts({}))).not.toContain("Not given");
    expect(Object.values(terms(facts({ type: "commercial_unit" })))).toContain("Not given");
  });

  test("the marks of the invented listings are no fact", () => {
    const shown = terms(facts({ details: { demonstration: true, area: { value: 900, unit: "sqft" } } }));
    expect(Object.keys(shown)).toEqual(["Area", "Bedrooms"]);
  });

  test("a number in the register leads to what it means", () => {
    expect(draw(facts({ type: "flat", identity: { reraNumber: "PCGRERA1" } }))).toContain('href="/en/rera"');
    expect(draw(facts({}))).not.toContain("/rera");
  });

  const key = (some: object, forSale?: { low: number; high: number }, forRent?: { low: number; high: number }) =>
    terms(<KeyFacts property={property(some)} lang="en" forSale={forSale} forRent={forRent} />);

  test("the price for a square foot, for one price and for several", () => {
    expect(key({}, { low: 45 * LAKH, high: 45 * LAKH })["Price per sq ft"]).toBe("₹5,000");
    expect(key({}, { low: 45 * LAKH, high: 54 * LAKH })["Price per sq ft"]).toBe("₹5,000 - ₹6,000");
  });

  test("no price for a square foot without a sale, without a size, or for a whole project", () => {
    const one = { low: 45 * LAKH, high: 45 * LAKH };
    expect(key({})).not.toHaveProperty("Price per sq ft");
    expect(key({ areaSqft: 0 }, one)).not.toHaveProperty("Price per sq ft");
    expect(key({ type: "project" }, one)).not.toHaveProperty("Price per sq ft");
  });

  test("the rent of a shop keeps its paise", () => {
    // 40,950 for 900 square feet
    const rent = { low: 40_950 * RUPEE, high: 40_950 * RUPEE };
    expect(Object.values(key({ type: "commercial_unit" }, undefined, rent))).toContain("₹45.50");
  });
});

describe("the price beside others here", () => {
  const month = (day: string, medianPaisePerSqft: number, some: object = {}) => ({
    month: day,
    type: "home",
    intent: "sale",
    recordCount: 12,
    medianPaisePerSqft,
    ...some,
  });
  /** This house: 45 lakh for 900 square feet, which is 5,000 a foot. */
  const place = (items: LocalPrices["items"] | null, some: object = {}) => (
    <PricePlace
      lang="en"
      prices={items && { minimumRecords: 10, items }}
      type="home"
      intent="sale"
      paise={45 * LAKH}
      areaSqft={900}
      place="Tatibandh"
      {...some}
    />
  );

  test("above, below and about the usual", () => {
    expect(text(place([month("2026-01-01", 400_000)]))).toContain("25% above the usual asking price here.");
    expect(text(place([month("2026-01-01", 1_000_000)]))).toContain("50% below the usual asking price here.");
    expect(text(place([month("2026-01-01", 500_000)]))).toContain("About the usual asking price here.");
    // Three in a hundred is about the same, four is not.
    expect(text(place([month("2026-01-01", 485_437)]))).toContain("About the usual");
    expect(text(place([month("2026-01-01", 480_769)]))).toContain("4% above");
  });

  test("the newest month counts, in whatever order they come", () => {
    const items = [month("2026-02-01", 400_000), month("2025-11-01", 900_000), month("2026-01-01", 700_000)];
    expect(text(place(items))).toContain("25% above");
    expect(text(place(items))).toContain("The middle asking price of 12 properties");
  });

  test("other kinds of property and rents say nothing about this one", () => {
    expect(draw(place([month("2026-01-01", 1, { type: "flat" }), month("2026-01-01", 1, { intent: "rent" })]))).toBe(
      "",
    );
  });

  test("nothing is said without records or without a size", () => {
    expect(draw(place(null))).toBe("");
    expect(draw(place([]))).toBe("");
    expect(draw(place([month("2026-01-01", 400_000)], { areaSqft: 0 }))).toBe("");
  });

  test("the longer bar is full and the other its share", () => {
    const widths = [...draw(place([month("2026-01-01", 400_000)])).matchAll(/width:([\d.]+)%/g)].map(([, one]) => one);
    expect(widths).toEqual(["100", "80"]);
  });
});

describe("the line of prices", () => {
  const point = (time: number, value: number) => ({ time, value, when: `day ${time}`, text: `₹${value}` });
  const line = (points: ReturnType<typeof point>[], steps?: boolean) =>
    draw(<PriceLine label="Prices" points={points} steps={steps} />);

  test("one price is no line", () => {
    expect(line([])).toBe("");
    expect(line([point(1, 5)])).toBe("");
  });

  test("the points stand by their time, and higher prices higher", () => {
    const at = [...line([point(0, 100), point(25, 200), point(100, 100)]).matchAll(/left:([\d.]+)%;top:([\d.]+)%/g)];
    expect(at.map(([, left]) => Number(left))).toEqual([0, 25, 100]);
    const [first, second, third] = at.map(([, , top]) => Number(top));
    expect(second).toBeLessThan(first!);
    expect(third).toBe(first);
  });

  test("a price that never changed, one of nothing, and two at one moment still draw", () => {
    for (const points of [
      [point(0, 100), point(10, 100)],
      [point(0, 0), point(10, 0)],
      [point(5, 100), point(5, 200)],
    ])
      expect(line(points)).not.toMatch(/NaN|Infinity/);
  });

  test("an asked price holds until it changes, so it moves in steps", () => {
    expect(line([point(0, 100), point(10, 200)], true)).toMatch(/M0\.00 [\d.]+H100\.00V[\d.]+"/);
    expect(line([point(0, 100), point(10, 200)])).toMatch(/M0\.00 [\d.]+L100\.00 [\d.]+"/);
  });
});

describe("a seller on the page", () => {
  const row = (some: Partial<ShownSeller> = {}, more: object = {}, lang: "en" | "hi" = "en") => (
    <SellerRow seller={seller(some)} property={property(more)} lang={lang} first contact={<b>CONTACT</b>} />
  );
  const paper = (kind: string, result: string) => ({ kind, result });

  test("only papers the state asks for are counted, and only passed ones", () => {
    const papers = [paper("title", "passed"), paper("tax", "pending"), paper("old", "passed")];
    const shown = text(row({ papers }));
    expect(shown).toContain("1 of 3 reviewed");
    expect(shown).toContain("Registered deed: reviewed");
    expect(shown).toContain("Tax receipt: given, not reviewed yet");
    expect(shown).toContain("Site map: missing, ask the seller");
    // A refused paper is no paper for the buyer.
    expect(text(row({ papers: [paper("title", "failed")] }))).toContain("Registered deed: missing");
  });

  test("the newest check stands first", () => {
    const check = (kind: string, checkedAt: string) => ({ kind, provider: "staff", checkedAt, expiresAt: null });
    const checks = [check("identity", "2026-01-01T00:00:00Z"), check("business", "2026-03-01T00:00:00Z")];
    const shown = text(row({ checks, liveVideoAt: "2026-02-01T00:00:00Z" }));
    const at = ["Business registration", "Live video with our staff", "Identity"].map((name) => shown.indexOf(name));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
  });

  test("no rating is shown before there is a review", () => {
    expect(text(row({ reviews: { average: null, count: 0 } }))).not.toContain("Rated");
    expect(text(row({ reviews: { average: 4.5, count: 2 } }))).toContain("Rated 4.5 of 5 by 2");
  });

  test("a paused property cannot be written about, and a preview neither written about nor reported", () => {
    expect(text(row())).toContain("CONTACT");
    expect(text(row({}, { frozen: true }))).not.toContain("CONTACT");
    expect(draw(row({}, { frozen: true }))).toContain("/en/report?type=offer");
    expect(text(row({}, { preview: true }))).not.toContain("CONTACT");
    expect(draw(row({}, { preview: true }))).not.toContain("/en/report?type=offer");
  });

  test("the answers about ownership say that nobody checked them", () => {
    const ownership = { allAgree: "yes", ownerDied: "no", loan: "unknown", courtCase: "no" } as const;
    expect(text(row({ ownership }))).toContain("We have not checked these answers.");
    expect(text(row())).not.toContain("We have not checked these answers.");
  });

  test("words of the seller are text, not code", () => {
    const description = `<img src=x onerror="alert(1)">`;
    expect(draw(row({ description, name: description }))).not.toContain("<img src=x");
  });

  test("in Hindi no English word of ours is left", () => {
    const shown = text(row({ description: "", papers: [] }, {}, "hi")).replace(/Ravi|CONTACT|OTP|RERA/g, "");
    expect(shown).not.toMatch(/[A-Za-z]{3,}/);
  });
});

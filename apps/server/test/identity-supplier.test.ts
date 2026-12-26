import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  CONSENT,
  compareNames,
  type IdentitySupplier,
  limits,
  pickSupplier,
  standIn,
  useSupplier,
} from "../src/identity-supplier.ts";
import { askWaiting } from "../src/modules/identity-check.ts";
import { lookAtRegisters, useRegister } from "../src/rera-register.ts";
import { switches } from "../src/settings.ts";
import { limits as asking } from "../src/supplier.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let one: Client;
let two: Client;

/** What the supplier says, by the session it gave. */
const says = new Map<string, () => Promise<unknown>>();
let sessions = 0;
const supplier = (more: Partial<IdentitySupplier> = {}) =>
  standIn({
    start: async () => ({ reference: `session-${++sessions}`, url: "https://supplier.invalid/check" }),
    status: async (session) => (await says.get(session)?.()) ?? { state: "waiting" },
    ...more,
  });
const done = (name: string, reference: string, more: object = {}) => ({
  state: "done",
  result: "passed",
  name,
  reference,
  ...more,
});

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [one, two] = await make.reviewers();
}, 120_000);
afterAll(async () => {
  switches.identitySupplier = false;
  switches.registers = false;
  await t.stop();
});
beforeEach(() => {
  switches.identitySupplier = true;
  useSupplier(supplier());
  limits.sample = 0;
});

const start = (who: Client) => who.post("/me/identity-check", { consent: true, consentVersion: CONSENT.version });
const rows = async (who: Client) =>
  (
    await t.owner.query("select * from verification where account_id = $1 and kind = 'identity' order by created_at", [
      who.id,
    ])
  ).rows;
const last = async (who: Client) => (await rows(who)).at(-1)!;

/** Starts a check, lets the supplier say `answer`, and delivers its message. */
async function answered(who: Client, answer: object) {
  await start(who);
  const session = `session-${sessions}`;
  says.set(session, async () => answer);
  await t.client().post("/identity-supplier/callback", { reference: session }, { origin: "" });
  return session;
}

async function sendCard(who: Client) {
  const made = await who.post("/me/verifications", {
    kind: "identity",
    documentId: await make.document(who, "identity"),
  });
  return made.body.id as string;
}
const decide = (who: Client, id: string, result = "passed") =>
  who.post(`/staff/verifications/${id}/decision`, { result, reason: "Compared with the card" });

describe("names", () => {
  test.each([
    ["Sunita Aggarwal", "Suneeta Agarwal"],
    ["Vikram Singh", "Wikram Singh"],
    ["Ramesh Kumar Sharma", "Sharma Ramesh Kumar"],
    ["R. K. Sharma", "Ramesh Kumar Sharma"],
    ["Priya Sharma", "प्रिया शर्मा"],
    ["विक्रम सिंह", "Vikram Singh"],
    ["Smt. Lata Verma", "LATA VERMA"],
  ])("%s is %s", (a, b) => expect(compareNames(a, b)).toBe("same"));

  test.each([
    ["Ramesh Sharma", "Ramesh Kumar Sharma"],
    ["Ramesh", "Ramesh Sharma"],
    ["R K", "Ramesh Kumar"],
    ["Amit Verma", "अमिता वर्मा"],
    ["Mohammed Ali", "Muhammad Ali"],
  ])("%s and %s are unclear", (a, b) => expect(compareNames(a, b)).toBe("unclear"));

  test("another name is far", () => expect(compareNames("Ramesh Sharma", "Sunita Verma")).toBe("far"));
});

describe("starting", () => {
  test("production refuses the stand-in, and the supplier without a lawyer's text", () => {
    const production = { NODE_ENV: "production" };
    expect(() => pickSupplier({ ...production, IDENTITY_SUPPLIER: "stand-in" }, false)).toThrow("stand-in");
    expect(() => pickSupplier(production, true)).toThrow("lawyer");
    expect(pickSupplier(production, false)).toBeNull();
    expect(pickSupplier(production, true, { placeholder: false })).toBeNull();
    expect(() => pickSupplier({ ...production, IDENTITY_SUPPLIER: "unknown" }, false)).toThrow("adapter");
  });

  test("switched off, everything goes to people", async () => {
    switches.identitySupplier = false;
    const asha = await t.signIn("Asha Verma");
    expect((await asha.get("/me/identity-check")).body).toMatchObject({ open: false, state: "none" });
    expect((await start(asha)).body.code).toBe("SWITCHED_OFF");
    const id = await sendCard(asha);
    expect(await last(asha)).toMatchObject({ level: null, provider: "document_review" });
    await decide(one, id);
    expect(await last(asha)).toMatchObject({ result: "passed", checked_by: one.id, second_by: null });
  });

  test("the consent is saved with its version", async () => {
    const asha = await t.signIn("Asha Verma");
    expect((await asha.post("/me/identity-check", { consent: false, consentVersion: CONSENT.version })).status).toBe(
      400,
    );
    expect((await start(asha)).body).toMatchObject({ state: "waiting", url: "https://supplier.invalid/check" });
    const { rows: kept } = await t.owner.query("select * from consent where account_id = $1 and purpose = $2", [
      asha.id,
      "identity_check",
    ]);
    expect(kept).toMatchObject([{ notice_version: CONSENT.version, given: true, language: "en" }]);
  });
});

describe("answers", () => {
  test("a clear one passes by itself, and saying it twice changes nothing", async () => {
    const asha = await t.signIn("Sunita Aggarwal");
    const session = await answered(asha, done("Suneeta Agarwal", "person-clear"));
    const first = await rows(asha);
    expect(first).toMatchObject([{ result: "passed", level: "clear", checked_by: null, sampled: false }]);
    expect(first[0].expires_at).toBeTruthy();
    const again = await t.client().post("/identity-supplier/callback", { reference: session }, { origin: "" });
    expect(again.status).toBe(204);
    expect(await rows(asha)).toEqual(first);
    expect((await start(asha)).body.code).toBe("WRONG_STEP");
  });

  test("nothing private is kept or logged", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    const asha = await t.signIn("Leela Das");
    await answered(asha, done("Leela Das", "person-private", { number: "999988887777", photo: "base64-picture" }));
    const other = await t.signIn("Meena Rao");
    await answered(other, done("Meena Rao", "9999 8888 7777"));
    await asha.post("/me/identity-check/refresh");
    expect(await last(other)).toMatchObject({ result: "pending", level: null });
    const { rows: kept } = await t.owner.query(
      `select row_to_json(v)::text as text from verification v where account_id = any($1)
       union all select row_to_json(a)::text from audit_event a where subject_id = any($1)`,
      [[asha.id, other.id]],
    );
    const everything = kept.map((row) => row.text).join() + JSON.stringify(logged.mock.calls);
    for (const secret of ["999988887777", "9999 8888", "base64-picture"]) expect(everything).not.toContain(secret);
    expect(logged).toHaveBeenCalledWith("identity supplier: wrong");
    logged.mockRestore();
  });

  test.each([
    ["down", () => Promise.reject(new Error("card 999988887777 refused"))],
    ["slow", () => new Promise(() => {})],
    ["wrong", async () => ({ state: "maybe" })],
  ])("a supplier that is %s leaves the way to a person open", async (fault, broken) => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    const wait = asking.waitMs;
    asking.waitMs = 50;
    const asha = await t.signIn("Kiran Joshi");
    useSupplier(supplier({ status: broken }));
    await start(asha);
    expect((await asha.post("/me/identity-check/refresh")).body).toEqual({ state: "waiting", reached: false });
    expect(logged.mock.calls).toEqual([[`identity supplier: ${fault}`]]);
    asking.waitMs = wait;
    logged.mockRestore();
    const id = await sendCard(asha);
    expect(await last(asha)).toMatchObject({ id, level: null, supplier_reference: null });
    expect((await decide(one, id)).body.result).toBe("passed");
  });

  test("a supplier that cannot start sends the person to the card", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    const start_ = vi.fn(() => Promise.reject(new Error("down")));
    useSupplier(supplier({ start: start_ }));
    for (let turn = 0; turn < asking.faultsToStop + 1; turn++) {
      const person = await t.signIn("Kiran Joshi");
      expect((await start(person)).body).toMatchObject({ state: "none", unavailable: true });
      expect(await rows(person)).toEqual([]);
    }
    // Then it is left alone for a while.
    expect(start_).toHaveBeenCalledTimes(asking.faultsToStop);
    logged.mockRestore();
  });

  test("an answer whose message was lost is asked for by the clock", async () => {
    const asha = await t.signIn("Rekha Nair");
    await start(asha);
    says.set(`session-${sessions}`, async () => done("Rekha Nair", "person-lost"));
    await t.owner.query("update verification set created_at = now() - interval '5 minutes' where account_id = $1", [
      asha.id,
    ]);
    await askWaiting(t.db);
    expect(await last(asha)).toMatchObject({ result: "passed", level: "clear" });
  });
});

describe("people", () => {
  test("an unclear one waits for the card and goes to one reviewer", async () => {
    const asha = await t.signIn("Mohammed Ali");
    await answered(asha, done("Muhammad Ali", "person-unclear"));
    const before = await last(asha);
    expect(before).toMatchObject({ result: "pending", level: "unclear", note: "name_unclear" });
    expect((await asha.get("/me/identity-check")).body.state).toBe("card_needed");
    expect((await asha.get("/me/verifications")).body.items[0].note).toBeNull();
    expect((await decide(one, before.id)).body.code).toBe("WRONG_STEP");
    const id = await sendCard(asha);
    const queue = (await one.get("/staff/queues/verifications")).body.items;
    expect(queue.find((item: { id: string }) => item.id === id)).toMatchObject({ level: "unclear" });
    expect((await decide(one, id)).body.result).toBe("passed");
  });

  test("a risky one needs two different reviewers", async () => {
    const first = await t.signIn("Gopal Iyer");
    await answered(first, done("Gopal Iyer", "person-shared"));
    const second = await t.signIn("Gopal Iyer");
    await answered(second, done("Gopal Iyer", "person-shared"));
    expect(await last(second)).toMatchObject({ result: "pending", level: "risky", note: "shared_reference" });
    const id = await sendCard(second);
    expect(await last(second)).toMatchObject({ level: "risky", note: "shared_reference" });
    expect((await decide(one, id)).body).toMatchObject({ result: "pending", needsSecond: true });
    expect((await decide(one, id)).body.code).toBe("SECOND_PERSON");
    expect(await last(second)).toMatchObject({ result: "pending", checked_by: one.id });
    expect((await decide(two, id)).body.result).toBe("passed");
    expect(await last(second)).toMatchObject({ result: "passed", checked_by: one.id, second_by: two.id });
  });

  test("a name far away, a complaint and a recent refusal are risky", async () => {
    const far = await t.signIn("Gopal Iyer");
    await answered(far, done("Sunita Verma", "person-far"));
    expect(await last(far)).toMatchObject({ level: "risky", note: "name_far" });

    const reported = await t.signIn("Nita Shah");
    await t.owner.query(
      `insert into complaint (category, subject_type, subject_id, description, acknowledge_by, resolve_by)
       values ('fraud', 'account', $1, 'Asks for money first', now() + interval '1 day', now() + interval '7 days')`,
      [reported.id],
    );
    await answered(reported, done("Nita Shah", "person-reported"));
    expect(await last(reported)).toMatchObject({ level: "risky", note: "complaint" });

    const refused = await t.signIn("Arun Pillai");
    await decide(one, await sendCard(refused), "failed");
    await sendCard(refused);
    expect(await last(refused)).toMatchObject({ level: "risky", note: "recent_refusal" });
  });

  test("some clear ones are looked at afterwards, and a wrong pass is withdrawn", async () => {
    limits.sample = 100;
    const asha = await t.signIn("Farida Khan");
    await answered(asha, done("Farida Khan", "person-sampled"));
    const row = await last(asha);
    expect(row).toMatchObject({ result: "passed", sampled: true });
    const listed = async () =>
      (await one.get("/staff/queues/identity-samples")).body.items.map((item: { id: string }) => item.id);
    expect(await listed()).toContain(row.id);
    const reply = await one.post(`/staff/identity-samples/${row.id}/decision`, {
      result: "failed",
      reason: "Not the same person",
    });
    expect(reply.body.result).toBe("revoked");
    expect(await last(asha)).toMatchObject({ result: "failed", revoked_by: one.id, checked_by: one.id });
    expect(await listed()).not.toContain(row.id);
  });
});

describe("registers", () => {
  test("looks only where the state rules allow it, once a day", async () => {
    const seller = await t.signIn("Broker Bose");
    const offer = await make.live(seller, { role: "broker" });
    const find = vi.fn(async () => ({ found: true, holder: "Broker Bose", validTo: "2030-01-01", copy: { page: 1 } }));
    const { rows: found } = await t.owner.query(
      "select p.state_code from offer o join property p on p.id = o.property_id where o.id = $1",
      [offer.offerId],
    );
    useRegister({ stateCode: found[0].state_code, find });
    switches.registers = true;
    await lookAtRegisters(t.db);
    expect(find).not.toHaveBeenCalled();
    await t.owner.query(
      "update state_rule_set set rules = rules || '{\"registerLook\": true}'::jsonb where state_code = $1",
      [found[0].state_code],
    );
    await lookAtRegisters(t.db);
    await lookAtRegisters(t.db);
    expect(find).toHaveBeenCalledTimes(1);
    const { rows: looks } = await t.owner.query("select * from register_look");
    expect(looks).toMatchObject([{ kind: "agent", number: "TEST-0001", found: true, copy: { page: 1 } }]);
  });
});

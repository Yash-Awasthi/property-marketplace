import { afterAll, beforeAll, expect, test } from "vitest";
import type { Client } from "../help.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const PASS = { result: "passed", reason: "Papers match" };
const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);

async function ask(who: Client, kind = "identity", reference?: string) {
  const documentId = await make.document(who, kind === "identity" ? "identity" : "rera_certificate");
  const made = await who.post("/me/verifications", { kind, documentId, ...(reference && { reference }) });
  return { id: made.body.id as string, documentId };
}
const row = async (table: "verification" | "authority", id: string) =>
  (await t.owner.query(`select * from ${table} where id = $1`, [id])).rows[0];
const notices = async (who: Client, template: string) =>
  (
    await t.owner.query("select 1 from notification where account_id = $1 and template = $2 and channel = 'site'", [
      who.id,
      template,
    ])
  ).rowCount;

test("a file swapped between opening and deciding is not passed", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Swapper");
  const first = await ask(person);
  const second = await ask(person);
  const old = await reviewer.post(`/staff/verifications/${first.id}/decision`, {
    ...PASS,
    documentId: first.documentId,
  });
  expect(old.body.code).toBe("PAPER_CHANGED");
  const wrong = await reviewer.post(`/staff/verifications/${second.id}/decision`, {
    ...PASS,
    documentId: first.documentId,
  });
  expect(wrong.body.code).toBe("PAPER_CHANGED");
  expect((await row("verification", second.id)).result).toBe("pending");
  const right = await reviewer.post(`/staff/verifications/${second.id}/decision`, {
    ...PASS,
    documentId: second.documentId,
  });
  expect(right.status).toBe(200);
  expect((await row("verification", second.id)).reviewed_document_id).toBe(second.documentId);
});

test("every pass has an end date", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Dated");
  const identity = await ask(person);
  const decide = (id: string, expiresOn?: string) =>
    reviewer.post(`/staff/verifications/${id}/decision`, { ...PASS, ...(expiresOn && { expiresOn }) });
  expect((await decide(identity.id, day(-2))).body.problems.expiresOn.code).toBe("time_past");
  expect((await decide(identity.id, day(800))).body.problems.expiresOn.code).toBe("too_large");
  expect((await decide(identity.id)).status).toBe(200);
  const months = await t.owner.query(
    "select expires_at between now() + interval '23 months' and now() + interval '25 months' as two_years from verification where id = $1",
    [identity.id],
  );
  expect(months.rows[0].two_years).toBe(true);

  const agent = await ask(person, "rera_agent", "AGENT-1");
  expect((await decide(agent.id)).body.problems.expiresOn.code).toBe("needed");
  expect((await decide(agent.id, day(900))).status).toBe(200);

  const shorter = await ask(await t.signIn("Short"));
  expect((await decide(shorter.id, day(30))).status).toBe(200);
  expect(new Date((await row("verification", shorter.id)).expires_at).getTime()).toBeLessThan(
    Date.now() + 32 * 86_400_000,
  );
});

test("a power of attorney needs its last day, and a title may have one", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Attorney");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "representative",
    property: await make.home(),
  });
  const paper = async (kind: string) => (await make.paper(seller, made.body.id, kind)).id;
  const decide = (id: string, expiresOn?: string) =>
    reviewer.post(`/staff/authority/${id}/decision`, { ...PASS, ...(expiresOn && { expiresOn }) });
  const attorney = await paper("power_of_attorney");
  expect((await decide(attorney)).body.problems.expiresOn.code).toBe("needed");
  expect((await decide(attorney, day(-2))).body.problems.expiresOn.code).toBe("time_past");
  expect((await decide(attorney, day(90))).status).toBe(200);
  expect((await row("authority", attorney)).expires_at).not.toBeNull();
  const title = await paper("title");
  expect((await decide(title)).status).toBe(200);
  expect((await row("authority", title)).expires_at).toBeNull();
});

test("a revoked identity takes both live offers out of view", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Forger");
  const one = await make.live(seller);
  const two = await make.live(seller);
  expect([await make.statusOf(one.offerId), await make.statusOf(two.offerId)]).toEqual(["live", "live"]);
  const { rows } = await t.owner.query(
    "select id from verification where account_id = $1 and kind = 'identity' and result = 'passed'",
    [seller.id],
  );
  const path = `/staff/verifications/${rows[0].id}/revoke`;
  expect((await reviewer.post(path, {})).status).toBe(400);
  expect((await reviewer.post(path, { reason: "The card is forged" })).status).toBe(200);
  expect([await make.statusOf(one.offerId), await make.statusOf(two.offerId)]).toEqual(["checking", "checking"]);
  expect(await notices(seller, "check_revoked")).toBe(1);
  expect(await row("verification", rows[0].id)).toMatchObject({
    result: "failed",
    revoke_reason: "The card is forged",
  });
  expect((await reviewer.post(path, { reason: "Once more" })).body.code).toBe("WRONG_STEP");
});

test("withdrawing the check of an office leaves the person's own, and the other way round", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("In an office");
  const made = await t.owner.query(
    "insert into organisation (name, kind, created_by) values ('Shree Homes', 'builder', $1) returning id",
    [person.id],
  );
  const pass = async (office: string | null) =>
    (
      await t.owner.query(
        `insert into verification (account_id, organisation_id, kind, provider, result, checked_at, expires_at)
         values ($1, $2, 'business', 'document_review', 'passed', now(), now() + interval '1 year') returning id`,
        [person.id, office],
      )
    ).rows[0].id as string;
  const revoke = (id: string) => reviewer.post(`/staff/verifications/${id}/revoke`, { reason: "The paper is forged" });
  const office = await pass(made.rows[0].id);
  const own = await pass(null);
  expect((await revoke(office)).status).toBe(200);
  expect((await row("verification", own)).result).toBe("passed");
  const again = await pass(made.rows[0].id);
  expect((await revoke(own)).status).toBe(200);
  expect((await row("verification", again)).result).toBe("passed");
});

test("a revoked title takes the offer out of view", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Forged deed");
  const { offerId } = await make.live(seller);
  const { rows } = await t.owner.query("select id from authority where offer_id = $1 and kind = 'title'", [offerId]);
  const done = await reviewer.post(`/staff/authority/${rows[0].id}/revoke`, { reason: "The deed is forged" });
  expect(done.status).toBe(200);
  expect(await make.statusOf(offerId)).toBe("checking");
});

test("the yes of an owner waits for the owner's own title", async () => {
  const [reviewer] = await make.reviewers();
  const broker = await t.signIn("Broker");
  const owner = await t.signIn("Unproved owner");
  const made = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  const [asked] = (await owner.get("/me/consent-requests")).body.items;
  await owner.post(`/me/consent-requests/${asked.id}`, { allow: true });
  expect((await reviewer.get(`/staff/authority/${asked.id}`)).body.ownerTitlePassed).toBe(false);
  expect((await reviewer.post(`/staff/authority/${asked.id}/decision`, PASS)).body.code).toBe("WRONG_STEP");
  await t.owner.query(
    `insert into authority (offer_id, kind, granted_by, result, checked_at) values ($1, 'title', $2, 'passed', now())`,
    [made.body.id, owner.id],
  );
  expect((await reviewer.get(`/staff/authority/${asked.id}`)).body.ownerTitlePassed).toBe(true);
  expect((await reviewer.post(`/staff/authority/${asked.id}/decision`, PASS)).status).toBe(200);
});

test("a refused paper is deleted and nothing keeps waiting for it", async () => {
  const [reviewer, colleague] = await make.reviewers();
  const person = await t.signIn("Full number");
  const check = await ask(person);
  const path = `/staff/documents/${check.documentId}/refuse`;
  const why = { reason: "The full number can be read" };
  // Not opened for the case yet.
  expect((await reviewer.post(path, why)).status).toBe(404);
  await reviewer.post("/staff/access", {
    subjectType: "document",
    subjectId: check.documentId,
    reason: "Looking first",
  });
  const link = (await reviewer.get(`/documents/${check.documentId}/link`)).body.url.replace("/v1", "");
  const claim = `/staff/queues/verifications/${check.id}/claim`;
  expect((await colleague.post(claim, {})).status).toBe(200);
  expect((await reviewer.post(path, why)).body.code).toBe("CLAIMED");
  expect((await colleague.delete(claim)).status).toBe(204);
  expect((await reviewer.post(path, why)).status).toBe(200);
  const { rows } = await t.owner.query("select state, rejected_reason from document where id = $1", [check.documentId]);
  expect(rows[0]).toEqual({ state: "rejected", rejected_reason: why.reason });
  expect(await row("verification", check.id)).toMatchObject({ result: "failed", note: why.reason });
  expect(await notices(person, "file_refused")).toBe(1);
  expect((await reviewer.get(link)).status).not.toBe(200);
});

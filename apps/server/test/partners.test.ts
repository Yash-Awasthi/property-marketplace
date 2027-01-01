import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, request as plain, type Server } from "node:http";
import { afterAll, beforeAll, expect, test } from "vitest";
import { keyedHash } from "../src/crypto.ts";
import { connect } from "../src/db.ts";
import { env } from "../src/env.ts";
import { description } from "../src/modules/partners/description.ts";
import {
  callOutside,
  isPublic,
  outside,
  outsideUrl,
  PAUSES,
  sendPartnerEvents,
  signature,
} from "../src/partner-events.ts";
import { settings, switches } from "../src/settings.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let worker: ReturnType<typeof connect>;
let owner: Client;
let buyer: Client;
let other: Client;
let server: Server;
let offerId: string;
let key: string;

/** What the invented outside world has heard, and how it answers. */
const heard: { host: string; path: string; headers: Record<string, unknown>; body: string }[] = [];
let answer: (path: string, body: string) => { status: number; body?: string };
const echo = (_path: string, body: string) => ({ status: 200, body: JSON.parse(body).challenge ?? "ok" });
const connected: string[] = [];
let txt: string[][] = [];
const real = { ...outside };

const row = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows[0];
const bearer = (value: string) => ({ authorization: `Bearer ${value}` });
const program = () => t.client();
const makeKey = async (who: Client, rights = ["listings.write", "listings.read", "leads.read"]) => {
  const made = await who.post("/office/keys", { name: "Our software", rights, days: 30 });
  expect(made.status).toBe(201);
  return made.body as { id: string; key: string };
};

beforeAll(async () => {
  server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => {
      const body = Buffer.concat(parts).toString();
      heard.push({ host: String(request.headers.host), path: request.url!, headers: request.headers, body });
      const given = answer(request.url!, body);
      response.writeHead(given.status, { location: "https://elsewhere.example.com/" }).end(given.body);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  outside.resolve = async (host) => [host === "inside.example.com" ? "10.0.0.5" : "93.184.216.34"];
  outside.txt = async () => txt;
  outside.request = ((options: Record<string, unknown>, listener: never) => {
    connected.push(String(options.host));
    const { port } = server.address() as { port: number };
    return plain({ ...options, host: "127.0.0.1", port, agent: false }, listener);
  }) as unknown as typeof outside.request;
  answer = echo;

  t = await startTest();
  make = maker(t);
  worker = connect(env.WORKER_DATABASE_URL, 4);
  owner = await t.signIn("Office owner");
  buyer = await t.signIn("Buyer");
  other = await t.signIn("Other owner");
  for (const [who, name] of [
    [owner, "Shree Homes"],
    [other, "Other Homes"],
  ] as const) {
    await make.verify(who);
    expect((await who.post("/office", { name, kind: "builder" })).status).toBe(201);
  }
  ({ offerId } = await make.live(owner, { role: "builder" }));
  await buyer.post(`/offers/${offerId}/conversations`, { message: { id: randomUUID(), body: "Is the gate blue?" } });
});
afterAll(async () => {
  Object.assign(outside, real);
  await worker.destroy();
  await make.stop();
  await t.stop();
  server.close();
});

test("a key is shown once, needs a fresh leader and is stored only as a hash", async () => {
  const made = await makeKey(owner);
  key = made.key;
  const stored = await row("select shown, key_hash from partner_key where id = $1", [made.id]);
  expect(key.startsWith(stored.shown)).toBe(true);
  expect(stored.key_hash.toString()).not.toContain(key);
  expect(JSON.stringify((await owner.get("/office/keys")).body)).not.toContain(key);
  expect((await buyer.post("/office/keys", { name: "x", rights: ["leads.read"], days: 1 })).body.code).toBe(
    "OFFICE_RIGHT",
  );
  await t.owner.query(
    "update session set created_at = now() - interval '1 day', fresh_until = null where account_id = $1",
    [owner.id],
  );
  const stale = await owner.post("/office/keys", { name: "x", rights: ["leads.read"], days: 1 });
  expect(stale.body.code).toBe("FRESH_CHECK");
  expect((await owner.delete(`/office/keys/${made.id}`)).body.code).toBe("FRESH_CHECK");
  await t.owner.query("update session set created_at = now() where account_id = $1", [owner.id]);
});

test("a key made with an older key for hashes works, and needs that key no longer once it is used", async () => {
  const old = await makeKey(owner);
  const stored = () => row("select key_hash, shown from partner_key where id = $1", [old.id]);
  const plain = createHash("sha256").update(old.key).digest();
  expect(await stored()).toEqual({ key_hash: plain, shown: old.key.slice(0, 10) });
  await t.owner.query("update partner_key set key_hash = $2, shown = $3 where id = $1", [
    old.id,
    keyedHash(old.key),
    old.key.slice(0, 9),
  ]);
  expect((await program().get("/partner/leads", bearer(old.key))).status).toBe(200);
  expect(await stored()).toEqual({ key_hash: plain, shown: old.key.slice(0, 10) });
  expect((await program().get("/partner/leads", bearer(old.key))).status).toBe(200);
  expect((await owner.delete(`/office/keys/${old.id}`)).status).toBe(204);
});

test("a listing comes in once for each reference, with the consent of the site", async () => {
  const body = {
    reference: "A-1",
    intent: "sale",
    sellerRole: "builder",
    property: await make.home(),
    terms: { pricePaise: 50_00_000_00 },
  };
  const send = (more: object) => program().post("/partner/listings", { ...body, ...more }, bearer(key));
  expect((await send({})).status).toBe(400);
  expect((await send({ publicPlace: "0" })).body.problems.publicPlace.code).toBe("public_place");
  const first = await send({ publicPlace: settings.publicPlaceText });
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({ created: true, listing: { reference: "A-1", status: "draft" } });
  const again = await send({ publicPlace: settings.publicPlaceText });
  expect(again.status).toBe(200);
  expect(again.body).toMatchObject({ created: false, listing: { id: first.body.listing.id } });
  expect(again.body.differs).toEqual([]);
  const dearer = await send({ publicPlace: settings.publicPlaceText, terms: { pricePaise: 60_00_000_00 } });
  expect(dearer.body.differs).toEqual(["pricePaise"]);
  const same = await send({ reference: "A-2", publicPlace: settings.publicPlaceText });
  expect(same.body.code).toBe("ALREADY_LISTED");
  const listed = await program().get("/partner/listings", bearer(key));
  expect(listed.body.items.map((item: { id: string }) => item.id).sort()).toEqual(
    [offerId, first.body.listing.id as string].sort(),
  );
  expect((await program().get("/partner/listings/A-1", bearer(key))).body.id).toBe(first.body.listing.id);
});

test("a boundary that is sent again is no difference, and another one is", async () => {
  const property = await make.plot("77/7");
  const { longitude: x, latitude: y } = property;
  const square = (d: number) => [
    [x - d, y - d],
    [x + d, y - d],
    [x + d, y + d],
    [x - d, y + d],
  ];
  const send = (d: number) => {
    const terms = { yearlyIncreasePercent: 5, availableFrom: "2027-01-15" };
    const body = {
      reference: "C-1",
      intent: "sale",
      sellerRole: "builder",
      terms,
      publicPlace: settings.publicPlaceText,
    };
    return program().post(
      "/partner/listings",
      { ...body, property: { ...property, boundary: square(d) } },
      bearer(key),
    );
  };
  expect((await send(0.0001)).status).toBe(201);
  expect((await send(0.0001)).body.differs).toEqual([]);
  expect((await send(0.0002)).body.differs).toEqual(["property.boundary"]);
});

test("a program takes a listing from the first call to closed", async () => {
  const body = {
    reference: "B-1",
    intent: "sale",
    sellerRole: "builder",
    property: await make.home(),
    terms: { pricePaise: 40_00_000_00 },
    publicPlace: settings.publicPlaceText,
  };
  const { listing } = (await program().post("/partner/listings", body, bearer(key))).body;
  const path = `/partner/listings/${listing.id}`;
  const changed = await program().patch(path, { terms: { pricePaise: 42_00_000_00 } }, bearer(key));
  expect(changed.body).toMatchObject({ pricePaise: 42_00_000_00, status: "draft" });

  const bytes = Buffer.alloc(8, 1);
  const photo = await program().post(`${path}/photos`, { kind: "photo", bytes: bytes.length }, bearer(key));
  expect(photo.status).toBe(201);
  const upload = photo.body.upload.replace("/v1", "");
  const sent = await t.app.inject({
    method: "PATCH",
    url: photo.body.upload,
    headers: { ...bearer(key), "upload-offset": "0", "content-type": "application/octet-stream" },
    payload: bytes,
  });
  expect(sent.statusCode).toBe(200);
  expect((await program().post(`${upload}/complete`, {}, bearer(key))).status).toBe(202);

  // The office's own listing that is live can be confirmed. A draft cannot.
  expect((await program().post(`/partner/listings/${offerId}/confirm`, {}, bearer(key))).status).toBe(200);
  expect((await program().post(`${path}/confirm`, {}, bearer(key))).body.code).toBe("WRONG_STEP");
  const submitted = await program().post(`${path}/submit`, {}, bearer(key));
  expect(submitted.body.code).toBe("INCOMPLETE");
  const closed = await program().post(`${path}/close`, { reason: "withdrawn" }, bearer(key));
  expect(closed.body.status).toBe("closed");
});

test("leads carry no number and no message, and another office sees nothing", async () => {
  const mine = await program().get("/partner/leads", bearer(key));
  expect(mine.body.items).toMatchObject([{ listingId: offerId, buyerName: "Buyer", state: "new", waits: true }]);
  expect(JSON.stringify(mine.body)).not.toMatch(/gate blue|\+91/);
  const theirs = await makeKey(other);
  expect((await program().get("/partner/leads", bearer(theirs.key))).body.items).toEqual([]);
  expect((await program().get("/partner/listings", bearer(theirs.key))).body.items).toEqual([]);
  expect((await program().get("/partner/listings/A-1", bearer(theirs.key))).status).toBe(404);
  expect((await other.delete(`/office/keys/${(await makeKey(owner)).id}`)).status).toBe(404);
});

test("a key does only what its rights and its maker allow", async () => {
  const narrow = await makeKey(owner, ["leads.read"]);
  expect((await program().get("/partner/listings", bearer(narrow.key))).body.code).toBe("NOT_ALLOWED");
  const demote = (role: string) =>
    t.owner.query("update organisation_member set role = $2 where account_id = $1", [owner.id, role]);
  await demote("member");
  expect((await program().get("/partner/leads", bearer(narrow.key))).body.code).toBe("OFFICE_RIGHT");
  await demote("owner");
  await t.owner.query("update partner_key set created_at = now() - interval '2 days', ends_at = now() where id = $1", [
    narrow.id,
  ]);
  expect((await program().get("/partner/leads", bearer(narrow.key))).body.code).toBe("KEY_ENDED");
});

test("a stolen key that was ended, and the switch, stop at once", async () => {
  const stolen = await makeKey(owner);
  expect((await program().get("/partner/leads", bearer(stolen.key))).status).toBe(200);
  expect((await owner.delete(`/office/keys/${stolen.id}`)).status).toBe(204);
  const refused = await program().get("/partner/leads", bearer(stolen.key));
  expect([refused.status, refused.body.code]).toEqual([401, "KEY_ENDED"]);
  switches.partners = false;
  expect((await program().get("/partner/leads", bearer(key))).body.code).toBe("SWITCHED_OFF");
  switches.partners = true;
});

test("only public addresses on https are called", async () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0"]) {
    expect(isPublic(address)).toBe(false);
  }
  for (const address of ["::1", "fe80::1", "fd00:ec2::254", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::"]) {
    expect(isPublic(address)).toBe(false);
  }
  expect(isPublic("93.184.216.34") && isPublic("2606:4700::1111")).toBe(true);
  for (const url of ["http://a.example.com", "https://127.0.0.1", "https://[::1]", "https://localhost"]) {
    expect(outsideUrl(url)).toBeNull();
  }
  expect(outsideUrl("https://a.example.com:8443/x")).toBeNull();
});

test("an address is proved before it hears anything", async () => {
  const add = (url: string) => owner.post("/office/addresses", { url, events: ["lead.created", "listing.changed"] });
  const before = heard.length;
  expect((await add("https://inside.example.com/hook")).status).toBe(400);
  expect(heard.length).toBe(before);
  answer = () => ({ status: 302 });
  expect((await add("https://hooks.example.com/hook")).status).toBe(400);
  expect(heard.length).toBe(before + 1);
  answer = () => ({ status: 200, body: "x".repeat(10_000) });
  expect((await add("https://hooks.example.com/hook")).status).toBe(400);
  expect((await row("select count(*)::int as n from partner_address")).n).toBe(0);
});

test("events are signed, tried for more than a day and then shown as failed", async () => {
  answer = echo;
  const made = await owner.post("/office/addresses", {
    url: "https://hooks.example.com/hook",
    events: ["listing.changed"],
  });
  expect(made.status).toBe(201);
  expect(connected.at(-1)).toBe("93.184.216.34");
  await t.owner.query("update offer set updated_at = now() where id = $1", [offerId]);

  answer = () => ({ status: 500 });
  heard.length = 0;
  await sendPartnerEvents(worker);
  const sent = heard.find((call) => call.body.includes(offerId))!;
  expect(sent.host).toBe("hooks.example.com");
  expect(JSON.parse(sent.body)).toMatchObject({ type: "listing.changed", data: { status: "live" } });
  const time = String(sent.headers["x-partner-timestamp"]);
  expect(sent.headers["x-partner-signature"]).toBe(`v1=${signature(made.body.secret, time, sent.body)}`);

  // Nothing is due again before its pause is over.
  const count = heard.length;
  await sendPartnerEvents(worker);
  expect(heard.length).toBe(count);
  expect(PAUSES.reduce((sum, pause) => sum + pause, 0)).toBeGreaterThan(86_400);
  for (let tried = 0; tried < PAUSES.length; tried++) {
    await t.owner.query("update partner_event set next_try_at = now() where given_up_at is null");
    await sendPartnerEvents(worker);
  }
  const shown = (await owner.get("/office/addresses")).body;
  expect(shown.failed[0]).toMatchObject({ kind: "listing.changed", lastAnswer: "status 500" });
  expect(await row("select count(*)::int as n from partner_event where given_up_at is null")).toEqual({ n: 0 });
  expect((await other.get("/office/addresses")).body.failed).toEqual([]);
});

test("an event is received when the answer says so, however long the answer is", async () => {
  await t.owner.query(
    `insert into partner_event (address_id, kind, data)
     select id, 'listing.changed', '{"note": "long answer"}' from partner_address where ended_at is null`,
  );
  const state = () =>
    row(
      "select delivered_at is not null as told, last_answer from partner_event where data ->> 'note' = 'long answer'",
    );
  answer = () => ({ status: 500, body: "x".repeat(200_000) });
  await sendPartnerEvents(worker);
  expect(await state()).toEqual({ told: false, last_answer: "status 500" });
  await t.owner.query("update partner_event set next_try_at = now() where data ->> 'note' = 'long answer'");
  answer = () => ({ status: 200, body: "x".repeat(200_000) });
  await sendPartnerEvents(worker);
  expect(await state()).toEqual({ told: true, last_answer: null });
  // An answer that has to be complete is still refused.
  await expect(callOutside("https://hooks.example.com/keys", { method: "GET", most: 4096 })).rejects.toThrow(
    "too large",
  );
  await t.owner.query("delete from partner_event where data ->> 'note' = 'long answer'");
});

test("an address that fails does not hold up another one of the same office", async () => {
  answer = echo;
  const url = "https://second.example.com/hook";
  expect((await owner.post("/office/addresses", { url, events: ["listing.changed"] })).status).toBe(201);
  answer = (_path, body) => (body.includes("to second") ? { status: 200 } : { status: 500 });
  await t.owner.query(
    `insert into partner_event (address_id, kind, data)
     select a.id, 'listing.changed', jsonb_build_object('note', case when a.url = $1 then 'to second' else 'to first' end)
     from partner_address a where a.ended_at is null`,
    [url],
  );
  await t.owner.query(
    "update partner_event set next_try_at = now() - interval '1 hour' where data ->> 'note' = 'to first'",
  );
  await sendPartnerEvents(worker);
  const told = await t.owner.query(
    "select data ->> 'note' as note, delivered_at is not null as told from partner_event where data ? 'note' order by 1",
  );
  expect(told.rows).toEqual([
    { note: "to first", told: false },
    { note: "to second", told: true },
  ]);
});

test("the sign-in of an office lets in only its own people with a proved domain", async () => {
  const domain = "shree.example.com";
  const email = `asha@${domain}`;
  const issuer = "https://login.example.com";
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "1", use: "sig" };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  let claims: Record<string, unknown> = {};
  let asked: URL;
  let signer = pair.privateKey;
  answer = (path, body) => {
    if (path === "/.well-known/openid-configuration") {
      const endpoints = {
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
      };
      return { status: 200, body: JSON.stringify({ issuer, ...endpoints }) };
    }
    if (path === "/keys") return { status: 200, body: JSON.stringify({ keys: [jwk] }) };
    const verifier = new URLSearchParams(body).get("code_verifier")!;
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(asked.searchParams.get("code_challenge"));
    const seconds = Math.floor(Date.now() / 1000);
    const token = `${encode({ alg: "RS256", kid: "1" })}.${encode({
      iss: issuer,
      aud: "client",
      iat: seconds,
      exp: seconds + 300,
      nonce: asked.searchParams.get("nonce"),
      email,
      email_verified: true,
      ...claims,
    })}`;
    const signed = sign("sha256", Buffer.from(token), signer).toString("base64url");
    return { status: 200, body: JSON.stringify({ id_token: `${token}.${signed}` }) };
  };
  const start = `/auth/office/start?domain=${domain}`;
  expect((await t.client().get(start)).status).toBe(404);
  const settingsSent = { issuer, clientId: "client", clientSecret: "secret", domain };
  expect((await owner.put("/office/sign-in", settingsSent)).status).toBe(204);
  expect((await t.client().get(start)).status).toBe(404);
  expect((await owner.post("/office/sign-in/proof")).status).toBe(400);
  txt = [[(await owner.get("/office/sign-in")).body.signIn.record.value]];
  expect((await owner.post("/office/sign-in/proof")).status).toBe(200);

  const attempt = async (state?: string) => {
    const browser = t.client();
    const gone = await browser.get(start);
    expect(gone.status).toBe(302);
    asked = new URL(String(gone.headers.location));
    return browser.get(`/auth/office/callback?code=abc&state=${state ?? asked.searchParams.get("state")}`);
  };
  // Nobody has this address yet, and no account is made for it.
  const accounts = () => row("select count(*)::int as n from account");
  const before = await accounts();
  expect((await attempt()).status).toBe(403);
  expect(await accounts()).toEqual(before);

  const asha = await t.signIn("Asha", email);
  expect((await attempt()).status).toBe(403);
  expect((await owner.post("/office/invites", { contact: email })).status).toBe(201);
  const good = await attempt();
  expect(good.status).toBe(302);
  expect(String(good.headers["set-cookie"])).toContain("session=");
  expect((await attempt("wrong")).status).toBe(403);
  for (const bad of [{ nonce: "x" }, { aud: "another" }, { iss: "https://x.example.com" }, { exp: 1 }]) {
    claims = bad;
    expect((await attempt()).status).toBe(403);
  }
  claims = { email: "asha@elsewhere.example.com" };
  expect((await attempt()).status).toBe(403);
  claims = {};
  signer = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  expect((await attempt()).status).toBe(403);
  signer = pair.privateKey;
  await t.makeStaff(asha.id, "support");
  expect((await attempt()).status).toBe(403);
});

test("the written description is that of the code", () => {
  const file = new URL("../../../docs/engineering/partner-interface.md", import.meta.url);
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const block = /(<!-- generated[^\n]*-->\n)[\s\S]*?(<!-- end of generated -->)/;
  const made = text.replace(block, (_all, start, end) => `${start}\n${description()}\n\n${end}`);
  if (process.env.WRITE_DOCS) writeFileSync(file, made);
  else expect(text).toBe(made);
});

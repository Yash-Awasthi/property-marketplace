import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { env } from "../src/env.ts";
import { SESSION_COOKIE } from "../src/http.ts";
import { readPhoto } from "../src/processing.ts";
import { stopReading } from "../src/read-text.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

// As in production. This runs before the imports, which read the settings once.
vi.hoisted(() => {
  process.env.STAFF_PASSKEY = "on";
  process.env.READ_PICTURES = "on";
});

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await stopReading();
  await make.stop();
  await t.stop();
  process.env.STAFF_PASSKEY = "off";
  process.env.READ_PICTURES = "off";
});

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
/** The few shapes of CBOR a passkey needs. */
const bytes = (data: Buffer) =>
  Buffer.concat([data.length < 24 ? Buffer.from([0x40 + data.length]) : Buffer.from([0x58, data.length]), data]);
const text = (value: string) => Buffer.concat([Buffer.from([0x60 + value.length]), Buffer.from(value)]);

/** A passkey kept in memory, answering as a phone or computer would. */
function authenticator() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(16);
  const rp = sha256(new URL(env.SITE_URL).hostname);
  const client = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: env.SITE_URL, crossOrigin: false }));
  const answer = (response: object) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });
  return {
    register(challenge: string) {
      const key = Buffer.concat([
        Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]),
        bytes(Buffer.from(jwk.x!, "base64url")),
        Buffer.from([0x22]),
        bytes(Buffer.from(jwk.y!, "base64url")),
      ]);
      // Flags: present, verified, key attached. Then a count of zero and an unnamed model.
      const data = Buffer.concat([rp, Buffer.from([0x45]), Buffer.alloc(4 + 16), Buffer.from([0, id.length]), id, key]);
      const attestation = Buffer.concat([
        Buffer.from([0xa3]),
        text("fmt"),
        text("none"),
        text("attStmt"),
        Buffer.from([0xa0]),
        text("authData"),
        bytes(data),
      ]);
      return answer({
        clientDataJSON: client("webauthn.create", challenge).toString("base64url"),
        attestationObject: attestation.toString("base64url"),
      });
    },
    signIn(challenge: string) {
      const data = Buffer.concat([rp, Buffer.from([0x05, 0, 0, 0, 1])]);
      const said = client("webauthn.get", challenge);
      return answer({
        clientDataJSON: said.toString("base64url"),
        authenticatorData: data.toString("base64url"),
        signature: sign("sha256", Buffer.concat([data, sha256(said)]), privateKey).toString("base64url"),
      });
    },
  };
}

/** Adds a passkey in the session opened by a code, then signs in with it. */
async function withPasskey(person: Client) {
  const key = authenticator();
  const asked = await person.post("/auth/passkeys/new");
  const added = await person.post("/auth/passkeys", { name: "Key", answer: key.register(asked.body.challenge) });
  expect(added.status, JSON.stringify(added.body)).toBe(201);
  const visitor = t.client();
  const question = await visitor.post("/auth/passkey-sessions/new");
  const reply = await visitor.post("/auth/passkey-sessions", key.signIn(question.body.challenge));
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  const cookie = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(String(reply.headers["set-cookie"]))![1]!;
  return t.client(cookie);
}

test("staff work opens for every role only after a sign-in with a passkey", async () => {
  expect([env.STAFF_PASSKEY, env.READ_PICTURES]).toEqual(["on", "on"]);
  for (const role of ["reviewer", "support", "admin"] as const) {
    const person = await make.staffMember(role);
    expect((await person.get("/staff/queues")).body.code, role).toBe("PASSKEY_NEEDED");
    const keyed = await withPasskey(person);
    expect((await keyed.get("/staff/queues")).status, role).toBe(200);
    // The older session stays closed, and cannot change the passkeys any more.
    expect((await person.get("/staff/queues")).body.code, role).toBe("PASSKEY_NEEDED");
    expect((await person.post("/auth/passkeys/new")).body.code, role).toBe("PASSKEY_NEEDED");
  }
});

test("a photo with a phone number is refused, and an ordinary one is accepted", { timeout: 120_000 }, async () => {
  const seller = await t.signIn("Sign painter");
  const offer = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const sharpSign = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#fff"/><text x="60" y="230" font-family="Arial" font-size="96" fill="#111">Call 98765 43210</text></svg>`,
    ),
  )
    .png()
    .toBuffer();
  const bad = await make.photo(seller, offer.body.id, sharpSign);
  const good = await make.photo(seller, offer.body.id);
  // Text is read by a job of its own once a picture is ready.
  for (const id of [bad, good]) await readPhoto(make.worker, id);
  const { media } = (await seller.get(`/offers/${offer.body.id}`)).body;
  const item = (id: string) => media.find((row: { id: string }) => row.id === id);
  expect(item(bad)).toMatchObject({ state: "rejected", rejectedReason: "contact_in_picture" });
  expect(item(good)).toMatchObject({ state: "ready" });
});

test("accounts in each state, a frozen property and a removed offer can be made", { timeout: 180_000 }, async () => {
  for (const state of ["active", "restricted", "suspended", "deleted"] as const) {
    const who = await make.account(state);
    const { rows } = await t.owner.query("select status from account where id = $1", [who.id]);
    expect(rows[0].status).toBe(state);
    expect((await who.get("/me")).status, state).toBe(state === "active" || state === "restricted" ? 200 : 401);
  }

  const frozen = await make.frozenProperty();
  expect((await t.client().get(`/properties/${frozen.propertyId}`)).body.frozen).toBe(true);

  const removed = await make.removedOffer();
  expect((await removed.seller.get(`/offers/${removed.offerId}`)).body.status).toBe("removed");
});

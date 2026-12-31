import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { env } from "../src/env.ts";

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
/** The few shapes of CBOR a passkey needs. */
const bytes = (data: Buffer) =>
  Buffer.concat([data.length < 24 ? Buffer.from([0x40 + data.length]) : Buffer.from([0x58, data.length]), data]);
const text = (value: string) => Buffer.concat([Buffer.from([0x60 + value.length]), Buffer.from(value)]);

const PRESENT = 0x01;
const VERIFIED = 0x04;
const HOLDS_KEY = 0x40;

/** What a forger or a broken device would answer differently. */
interface Twist {
  origin?: string;
  site?: string;
  /** False when the device did not ask for a finger, a face or a code. */
  verified?: boolean;
  count?: number;
  type?: string;
}

/** A passkey kept in memory, answering as a phone or computer would. */
export function authenticator() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(16);
  let used = 0;

  const said = (type: string, challenge: string, twist: Twist) =>
    Buffer.from(
      JSON.stringify({ type: twist.type ?? type, challenge, origin: twist.origin ?? env.SITE_URL, crossOrigin: false }),
    );
  const site = (twist: Twist) => sha256(twist.site ?? new URL(env.SITE_URL).hostname);
  const flags = (twist: Twist, more = 0) => Buffer.from([PRESENT | (twist.verified === false ? 0 : VERIFIED) | more]);
  const answer = (response: object) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });

  return {
    id: id.toString("base64url"),
    register(challenge: string, twist: Twist = {}) {
      const key = Buffer.concat([
        Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]),
        bytes(Buffer.from(jwk.x!, "base64url")),
        Buffer.from([0x22]),
        bytes(Buffer.from(jwk.y!, "base64url")),
      ]);
      const data = Buffer.concat([
        site(twist),
        flags(twist, HOLDS_KEY),
        Buffer.alloc(4 + 16),
        Buffer.from([0, id.length]),
        id,
        key,
      ]);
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
        clientDataJSON: said("webauthn.create", challenge, twist).toString("base64url"),
        attestationObject: attestation.toString("base64url"),
      });
    },
    signIn(challenge: string, twist: Twist = {}) {
      const count = Buffer.alloc(4);
      count.writeUInt32BE(twist.count ?? ++used);
      const data = Buffer.concat([site(twist), flags(twist), count]);
      const client = said("webauthn.get", challenge, twist);
      return answer({
        clientDataJSON: client.toString("base64url"),
        authenticatorData: data.toString("base64url"),
        signature: sign("sha256", Buffer.concat([data, sha256(client)]), privateKey).toString("base64url"),
      });
    },
  };
}

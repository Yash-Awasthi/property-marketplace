import { afterEach, beforeEach, expect, it, vi } from "vitest";

const started = vi.fn();
const fills = vi.fn();
vi.mock("@simplewebauthn/browser", () => ({
  startAuthentication: started,
  browserSupportsWebAuthnAutofill: fills,
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

const { askPasskey, enterWith, tellName, tellPasskeys } = await import("./passkey");

const [unknown, all, details] = [vi.fn(async () => {}), vi.fn(async () => {}), vi.fn(async () => {})];
const kept = new Map<string, string>();
const network = vi.fn();
const answers = (status: number, body: object) => network.mockResolvedValue(Response.json(body, { status }));

beforeEach(() => {
  for (const mock of [started, fills, unknown, all, details, network]) mock.mockReset();
  for (const mock of [unknown, all, details]) mock.mockResolvedValue(undefined);
  kept.clear();
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("location", { hostname: "site.test" });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
  });
  vi.stubGlobal("PublicKeyCredential", {
    signalUnknownCredential: unknown,
    signalAllAcceptedCredentials: all,
    signalCurrentUserDetails: details,
  });
});
afterEach(() => vi.unstubAllGlobals());

const given = { rpId: "site.test", answer: { id: "key" } as never };

it("asks quietly only where the field can show passkeys", async () => {
  fills.mockResolvedValue(false);
  expect(await askPasskey(true)).toBeNull();
  expect(network).not.toHaveBeenCalled();
  fills.mockResolvedValue(true);
  answers(200, { rpId: "site.test", challenge: "one" });
  started.mockResolvedValue({ id: "key" });
  expect(await askPasskey(true)).toEqual(given);
  expect(started).toHaveBeenCalledWith(expect.objectContaining({ useBrowserAutofill: true }));
});

it("takes a closed question for no answer", async () => {
  answers(200, { rpId: "site.test", challenge: "one" });
  started.mockRejectedValue(new Error("NotAllowedError"));
  expect(await askPasskey()).toBeNull();
});

it("remembers on this device that a passkey was used", async () => {
  answers(201, { appealOnly: false });
  expect(await enterWith(given)).toEqual({ appealOnly: false });
  expect(kept.get("passkey-here")).toBe("1");
  expect(unknown).not.toHaveBeenCalled();
});

it("tells the password manager of a passkey that was removed, and of no other fault", async () => {
  answers(404, { code: "PASSKEY_UNKNOWN", message: "Removed" });
  await expect(enterWith(given)).rejects.toThrow("Removed");
  expect(unknown).toHaveBeenCalledWith({ rpId: "site.test", credentialId: "key" });
  unknown.mockClear();
  answers(422, { code: "CODE_WRONG", message: "Wrong" });
  await expect(enterWith(given)).rejects.toThrow("Wrong");
  expect(unknown).not.toHaveBeenCalled();
  expect(kept.size).toBe(0);
});

it("sends the whole list and the new name", async () => {
  answers(200, { rpId: "site.test", userId: "me", items: [{ id: "a" }, { id: "b" }] });
  await tellPasskeys();
  expect(all).toHaveBeenCalledWith({ rpId: "site.test", userId: "me", allAcceptedCredentialIds: ["a", "b"] });
  answers(200, { rpId: "site.test", userId: "me", items: [{ id: "a" }] });
  await tellName("New name");
  expect(details).toHaveBeenCalledWith({ rpId: "site.test", userId: "me", name: "New name", displayName: "New name" });
});

it("asks for nothing in a browser that does not listen", async () => {
  vi.stubGlobal("PublicKeyCredential", undefined);
  await tellPasskeys();
  await tellName("New name");
  expect(network).not.toHaveBeenCalled();
  answers(404, { code: "PASSKEY_UNKNOWN", message: "Removed" });
  await expect(enterWith(given)).rejects.toThrow("Removed");
});

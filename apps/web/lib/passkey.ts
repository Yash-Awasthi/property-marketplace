import type { AuthenticationResponseJSON } from "@simplewebauthn/browser";
import { ApiError, api } from "./api";
import { rememberPasskey } from "./passkey-here";

/** What a browser can be told about passkeys, where it listens. */
interface Signals {
  signalUnknownCredential?: (known: { rpId: string; credentialId: string }) => Promise<void>;
  signalAllAcceptedCredentials?: (known: {
    rpId: string;
    userId: string;
    allAcceptedCredentialIds: string[];
  }) => Promise<void>;
  signalCurrentUserDetails?: (known: {
    rpId: string;
    userId: string;
    name: string;
    displayName: string;
  }) => Promise<void>;
}
const signals = () => (globalThis.PublicKeyCredential ?? {}) as unknown as Signals;

export interface OwnPasskeys {
  rpId: string;
  userId: string;
  items: { id: string; name: string; createdAt: string }[];
}

export interface Answer {
  rpId: string;
  answer: AuthenticationResponseJSON;
}

type Options = Parameters<typeof import("@simplewebauthn/browser").startAuthentication>[0]["optionsJSON"];

/**
 * The device asks which passkey to use. `quiet` only puts them among the suggestions of the field, and waits there until
 * one is chosen or another question takes its place. Null when none was given.
 */
export async function askPasskey(quiet = false): Promise<Answer | null> {
  const { startAuthentication, browserSupportsWebAuthnAutofill } = await import("@simplewebauthn/browser");
  if (quiet && !(await browserSupportsWebAuthnAutofill())) return null;
  const optionsJSON = await api<Options>("/auth/passkey-sessions/new", { method: "POST", body: {} });
  const answer = await startAuthentication({ optionsJSON, useBrowserAutofill: quiet }).catch(() => null);
  return answer && { rpId: optionsJSON.rpId ?? location.hostname, answer };
}

/** Ends a quiet question. */
export const stopAsking = () =>
  import("@simplewebauthn/browser").then(({ WebAuthnAbortService }) => WebAuthnAbortService.cancelCeremony());

export async function enterWith<T>({ rpId, answer }: Answer): Promise<T> {
  try {
    const entered = await api<T>("/auth/passkey-sessions", { method: "POST", body: answer });
    rememberPasskey();
    return entered;
  } catch (problem) {
    // The password manager still has a passkey that was removed here, and can stop offering it.
    if (problem instanceof ApiError && problem.code === "PASSKEY_UNKNOWN") {
      await signals()
        .signalUnknownCredential?.({ rpId, credentialId: answer.id })
        .catch(() => {});
    }
    throw problem;
  }
}

/** Only with a list that was read just now: a passkey that is missing in it is hidden on every device of the person. */
export async function tellPasskeys() {
  if (!signals().signalAllAcceptedCredentials) return;
  const { rpId, userId, items } = await api<OwnPasskeys>("/auth/passkeys");
  await signals().signalAllAcceptedCredentials!({
    rpId,
    userId,
    allAcceptedCredentialIds: items.map(({ id }) => id),
  });
}

/** The password manager shows the passkeys under this name. */
export async function tellName(name: string) {
  if (!signals().signalCurrentUserDetails) return;
  const { rpId, userId, items } = await api<OwnPasskeys>("/auth/passkeys");
  if (items.length) await signals().signalCurrentUserDetails!({ rpId, userId, name, displayName: name });
}

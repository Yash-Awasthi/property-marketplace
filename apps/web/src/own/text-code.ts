/**
 * Chrome on a phone can take the code out of the SMS itself, after the person agrees. It reads only a message whose
 * last line names this site (SMS_CODE_LINE on the server). For any other message nothing happens.
 */
import { put } from "./layer";

interface TextCode {
  code?: string;
}

let waiting: AbortController | undefined;

export async function waitForCode(field: HTMLInputElement) {
  waiting?.abort();
  const mine = new AbortController();
  const { signal } = mine;
  waiting = mine;
  field.form?.addEventListener("submit", () => mine.abort(), { signal });
  // Going back to the number takes the field away.
  document.addEventListener("click", () => setTimeout(() => field.isConnected || mine.abort()), { signal });
  const ask = { otp: { transport: ["sms"] }, signal } as CredentialRequestOptions;
  const got = (await navigator.credentials.get(ask).catch(() => null)) as TextCode | null;
  if (!got?.code || !field.isConnected) return;
  put(field, got.code);
  // Some forms go on by themselves once the code is whole.
  setTimeout(() => signal.aborted || field.form?.requestSubmit(), 50);
}

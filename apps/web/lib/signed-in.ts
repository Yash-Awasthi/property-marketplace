/** True when this browser has a session cookie. The server still decides what it allows. */
export const looksSignedIn = () => document.cookie.split("; ").includes("signed_in=1");

/** What the header keeps of the reader (lib/who.ts). The prefix lets sign-out take it away with everything else kept here. */
export const WHO = "kept::who";
export function forgetWho() {
  try {
    sessionStorage.removeItem(WHO);
  } catch {}
}

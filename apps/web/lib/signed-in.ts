/** True when this browser has a session cookie. The server still decides what it allows. */
export const looksSignedIn = () => document.cookie.split("; ").includes("signed_in=1");

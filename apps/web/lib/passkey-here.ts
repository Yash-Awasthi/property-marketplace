/**
 * Whether a passkey was used in this browser before. Only then does the sign-in ask the server for a question at once,
 * so that all others are spared the request.
 */
const KEY = "passkey-here";

export const passkeyHere = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const rememberPasskey = () => {
  try {
    localStorage.setItem(KEY, "1");
  } catch {}
};

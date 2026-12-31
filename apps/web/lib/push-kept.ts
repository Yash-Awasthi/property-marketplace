const KEPT = "push-kept";

/** The account for which this browser was named to the server, once in each tab. */
export const pushKept = () => sessionStorage.getItem(KEPT);
export const keepPushFor = (accountId: string) => sessionStorage.setItem(KEPT, accountId);

/** A new session has to name this browser again. */
export const forgetPush = () => {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {}
};

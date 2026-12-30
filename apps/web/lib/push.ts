import { ApiError, api } from "./api";
import { leaving } from "./leaving";

export type PushState = "off" | "on" | "refused" | "unsupported" | "home" | "failed";

/** An iPad with the desktop view calls itself a Mac, but has a touch screen. */
export const isApplePhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Opened from the home screen. */
export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // An iPhone can show notices only for a site on its home screen.
    return isApplePhone() && !isInstalled() ? "home" : "unsupported";
  }
  if (Notification.permission === "denied") return "refused";
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? "on" : "off";
}

const current = async () => (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
const send = (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  return api("/me/push-subscriptions", { method: "POST", body: { endpoint, keys } });
};

const KEPT = "push-kept";
/** A new session has to name this browser again. */
export const forgetPush = () => {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {}
};

/** Notices belong to a session, so a browser that allowed them says so again, once in each tab. */
export async function keepPush(accountId: string): Promise<void> {
  try {
    if (Notification.permission !== "granted" || sessionStorage.getItem(KEPT) === accountId) return;
    const subscription = await current();
    if (!subscription) return;
    await send(subscription);
    sessionStorage.setItem(KEPT, accountId);
  } catch {}
}

/** Notices end with the session. A fault with them never stops the signing out. */
export async function signOut(): Promise<void> {
  const subscription = await current().catch(() => null);
  if (subscription) {
    await api("/me/push-subscriptions", { method: "DELETE", body: { endpoint: subscription.endpoint } }).catch(
      () => {},
    );
  }
  // The page hears of the end too, and must not take the person to the sign-in.
  leaving.now = true;
  await api("/auth/sessions/current", { method: "DELETE" }).catch((problem) => {
    leaving.now = false;
    throw problem;
  });
  forgetPush();
  await subscription?.unsubscribe().catch(() => {});
}

/** Call it from a click, because browsers ask only then. */
export async function allowPush(pushKey: string): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  try {
    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: pushKey,
    });
    await send(subscription);
    return "on";
  } catch (problem) {
    if (problem instanceof ApiError) throw problem;
    return "failed";
  }
}

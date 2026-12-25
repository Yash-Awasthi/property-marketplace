import { ApiError, api } from "./api";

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
    const { endpoint, keys } = subscription.toJSON();
    await api("/me/push-subscriptions", { method: "POST", body: { endpoint, keys } });
    return "on";
  } catch (problem) {
    if (problem instanceof ApiError) throw problem;
    return "failed";
  }
}

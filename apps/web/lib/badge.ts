/** The number on the icon of the installed site. 0 takes it away. */
export const showBadge = (unread: number) => {
  // It does not exist everywhere, and refuses where notices are not allowed.
  navigator.setAppBadge?.(unread).catch(() => {});
};

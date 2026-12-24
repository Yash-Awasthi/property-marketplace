/** Development inbox. A real sender replaces this and is chosen by SMS_PROVIDER. */
const inbox: { to: string; text: string }[] = [];

export async function sendText(to: string, text: string): Promise<void> {
  inbox.push({ to, text });
  if (inbox.length > 200) inbox.shift();
  if (process.env.NODE_ENV !== "test") console.log(`[development inbox] ${to}: ${text}`);
}

export const lastText = (to: string) => inbox.findLast((message) => message.to === to)?.text;

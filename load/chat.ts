import { randomUUID } from "node:crypto";
import { type Ask, any, type People } from "./run.ts";

/** A signed-in buyer opens the list of chats, reads one and writes. */
export async function chat(ask: Ask, { buyers }: People): Promise<void> {
  const { token, conversation } = any(buyers);
  await ask("chat list", "GET", "/v1/conversations", { token });
  await ask("chat read", "GET", `/v1/conversations/${conversation}/messages`, { token });
  await ask("chat send", "POST", `/v1/conversations/${conversation}/messages`, {
    token,
    body: { id: randomUUID(), body: "Can I visit on Sunday at eleven?" },
  });
}

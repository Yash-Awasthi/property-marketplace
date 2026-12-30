import type { FastifyInstance } from "fastify";
import { calls } from "./conversations/calls.ts";
import { chats } from "./conversations/chats.ts";
import { heldMessages } from "./conversations/held.ts";
import { messages } from "./conversations/messages.ts";
import { recording } from "./conversations/recording.ts";
import { reviews } from "./conversations/reviews.ts";
import { sellers } from "./conversations/sellers.ts";
import { visits } from "./conversations/visits.ts";

export { countConfirmed, deliver, sendMessage } from "./conversations/held.ts";
export { markRead, readMessages } from "./conversations/messages.ts";
export { messageInput, type NewMessage, needIdentity, saveMessage } from "./conversations/shared.ts";
export { cancelVisitsWith } from "./conversations/visits.ts";

export async function conversations(app: FastifyInstance) {
  chats(app);
  messages(app);
  heldMessages(app);
  calls(app);
  recording(app);
  visits(app);
  reviews(app);
  sellers(app);
}

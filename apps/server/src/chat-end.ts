import { sql } from "./db.ts";
import { settings } from "./settings.ts";

const quietSince = sql`coalesce(conversation.last_message_at, conversation.created_at)`;
const quietTime = sql`make_interval(days => ${settings.chatCloseDays})`;

/**
 * When a chat was closed, or null. Needs `conversation` and `offer` in the query.
 * Worked out on reading, so an offer that comes back opens its chats again.
 */
export const chatClosedAt = sql<Date | null>`coalesce(conversation.closed_at,
  case when offer.status in ('closed', 'expired', 'removed') and ${quietSince} < now() - ${quietTime}
  then ${quietSince} + ${quietTime} end)`;

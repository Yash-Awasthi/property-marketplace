import type { Db } from "./db.ts";
import type { AccountStatus } from "./db-types.ts";
import type { ErrorCode } from "./errors.ts";

/** An account as the rest of the program sees it. "leaving" asked to be deleted and can still come back. */
export type AccountState = "active" | "restricted" | "leaving" | "suspended";

/**
 * Who may still use a route. Each step lets in one more state than the one before:
 * active, restricted, leaving, and a banned person in a session for the appeal.
 * "anyone" needs no account, so a banned person is only a visitor there: their session for the appeal
 * is refused with APPEAL_ONLY.
 */
export type Who = "active" | "restricted" | "leaving" | "appeal" | "anyone";

declare module "fastify" {
  interface FastifyContextConfig {
    /** For new routes that change something. The older ones are in the table of restriction.ts. */
    who?: Who;
  }
}

const TABLE: Record<Who, string[]> = {
  anyone: [
    "POST /auth/codes",
    "POST /auth/sessions",
    "POST /auth/passkey-sessions/new",
    "POST /auth/passkey-sessions",
    "POST /complaints",
    "POST /payments/notices",
  ],
  appeal: [
    "GET /me",
    "GET /me/data",
    "GET /me/complaints",
    "GET /me/notifications",
    "GET /me/offers",
    "GET /offers/:id",
    "GET /complaints/:number",
    "POST /me/data-requests",
    "POST /offers/:id/appeal",
    "POST /complaints/:number/appeal",
    "DELETE /auth/sessions/:id",
    "DELETE /auth/sessions",
    "DELETE /me/push-subscriptions",
    "POST /auth/fresh/codes",
    "POST /auth/fresh",
    "POST /auth/fresh/passkey/new",
    "POST /auth/fresh/passkey",
  ],
  leaving: [
    "POST /auth/passkeys/new",
    "POST /auth/passkeys",
    "DELETE /auth/passkeys/:id",
    "POST /me/consents",
    "POST /me/notifications/read",
  ],
  restricted: [
    "PATCH /me",
    "PUT /me/notification-choices",
    "POST /me/push-subscriptions",
    "PUT /me/nominee",
    "DELETE /me/nominee",
    "PUT /me/blocks/:id",
    "DELETE /me/blocks/:id",
    "PUT /me/saved/:id",
    "DELETE /me/saved/:id",
    "PUT /me/comparison",
    "POST /me/searches",
    "PATCH /me/searches/:id",
    "DELETE /me/searches/:id",
    "POST /states/:code/interest",
    "POST /me/consent-requests/:id",
    "POST /me/consent-requests/:id/price",
    "DELETE /properties/:id/broker-consents/:offerId",
    "POST /properties/:id/other-offers/:offerId/take-down",
    "POST /offers/:id/close",
    "DELETE /media/:id",
    "POST /conversations/:id/messages",
    "POST /me/held-messages/:id/review",
    "PUT /conversations/:id/read",
    "PUT /conversations/:id/call-permission",
    "POST /calls/:id/:action",
    "PUT /calls/:id/recording-consent",
    "POST /visits/:id/:action",
    "POST /visits/:id/share",
    "DELETE /subscriptions/:id",
  ],
  active: [
    "POST /me/verifications",
    "POST /properties/match",
    "POST /properties/:id/corrections",
    "POST /offers",
    "PATCH /offers/:id",
    "PUT /offers/:id/rooms",
    "POST /offers/:id/capture",
    "POST /offers/:id/capture/answer",
    "POST /offers/:id/submit",
    "POST /offers/:id/reopen",
    "POST /offers/:id/confirm-availability",
    "POST /offers/:id/authority",
    "POST /offers/:id/papers",
    "POST /offers/:id/live-video",
    "POST /offers/:id/site-visits",
    "POST /offers/:id/media",
    "PATCH /media/:id",
    "POST /documents",
    "PATCH /uploads/:table/:id",
    "POST /uploads/:table/:id/complete",
    "POST /offers/:id/conversations",
    "POST /conversations/:id/calls",
    "POST /conversations/:id/visits",
    "POST /visits/:id/review",
    "POST /reviews/:id/reply",
    "POST /referrals",
    "POST /subscriptions",
    "POST /campaigns",
    "PATCH /campaigns/:id",
  ],
};
const RULES = new Map(Object.entries(TABLE).flatMap(([who, routes]) => routes.map((route) => [route, who as Who])));

const STATES: Record<Exclude<Who, "anyone">, AccountState[]> = {
  active: ["active"],
  restricted: ["active", "restricted"],
  leaving: ["active", "restricted", "leaving"],
  appeal: ["active", "restricted", "leaving", "suspended"],
};

/** Accounts that others may still write to, call and see. */
export const REACHABLE: AccountStatus[] = ["active", "restricted"];

export const stateOf = (account: { status: AccountStatus; deleteAfter: string | Date | null }): AccountState => {
  if (account.status === "suspended" || account.status === "deleted") return "suspended";
  return account.deleteAfter ? "leaving" : account.status;
};

/** What a person is told about their own account. `until`: a person looks at the restriction by then. */
export async function restrictionOf(db: Db, person: { id: string; state: AccountState }) {
  const row = await db
    .selectFrom("account")
    .where("id", "=", person.id)
    .select(["status", "restrictedReason", "restrictedUntil"])
    .executeTakeFirstOrThrow();
  const held = row.status === "restricted" || row.status === "suspended";
  return {
    status: person.state,
    restriction: held ? { reason: row.restrictedReason ?? "other", until: row.restrictedUntil } : null,
  };
}

/** The rule for a route, or null when a route that changes something has none. */
export function ruleFor(method: string, url: string, own?: Who): Who | null {
  if (own) return own;
  const path = url.replace(/^\/v1/, "");
  const listed = RULES.get(`${method === "HEAD" ? "GET" : method} ${path}`);
  if (listed) return listed;
  if (path.startsWith("/staff/")) return "active";
  return method === "GET" || method === "HEAD" ? "leaving" : null;
}

/** Why this person may not use the route, or null. A route without a rule is for active accounts only. */
export function refusal(state: AccountState, rule: Who | null): ErrorCode | null {
  if (rule === "anyone" && state !== "suspended") return null;
  if (rule !== "anyone" && STATES[rule ?? "active"].includes(state)) return null;
  return state === "suspended" ? "APPEAL_ONLY" : "RESTRICTED";
}

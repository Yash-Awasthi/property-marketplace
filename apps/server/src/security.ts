import type { FastifyRequest } from "fastify";
import type { Db, Trx } from "./db.ts";

export type SecurityKind =
  | "sign_in"
  | "sign_out"
  | "code_wrong"
  | "staff_refused"
  | "paper_opened"
  | "data_downloaded"
  | "passkey_added"
  | "passkey_removed"
  | "account_deleted"
  | "nominee_read"
  | "many_openings";

/** Kept for a year as evidence. Never put a code, a token or a contact in details. */
export const recordSecurity = (
  db: Db | Trx,
  request: FastifyRequest,
  kind: SecurityKind,
  accountId: string | null,
  details: Record<string, unknown> = {},
) =>
  db
    .insertInto("securityEvent")
    .values({
      kind,
      accountId,
      address: request.ip.slice(0, 60),
      device: request.headers["user-agent"]?.slice(0, 200) ?? null,
      details: JSON.stringify(details),
    })
    .execute();

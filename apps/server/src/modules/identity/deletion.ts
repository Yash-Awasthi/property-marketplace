import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hideAccount } from "../../account-end.ts";
import { sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, limit, requireFresh, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { recordSecurity } from "../../security.ts";
import { settings } from "../../settings.ts";
import type { AfterCommit } from "../../take-down.ts";
import { leaveAnyOffice } from "../organisations.ts";
import { keepEnoughAdmins } from "../staff.ts";
import { checkName } from "./profile.ts";
import { forget } from "./shared.ts";

/** What staff can correct. Everything else the person changes themselves, or has its own request. */
const FIELDS = ["name", "rera_agent_number", "business_number"] as const;
const CHECK_KIND = { rera_agent_number: "rera_agent", business_number: "business" } as const;

/** Each of these waits for a person. */
const FOR_STAFF_PER_DAY = 10;

const asked = z
  .object({
    kind: z.enum(["download", "correct", "delete", "nominate"]),
    details: z.string().max(2000).default(""),
    field: z.enum(FIELDS).optional(),
    value: z.string().trim().max(80).optional(),
  })
  .superRefine((body, ctx) => {
    if (body.kind !== "correct") return;
    for (const name of ["field", "value"] as const) {
      if (body[name]) continue;
      ctx.addIssue({ code: "custom", path: [name], message: "This is needed", params: { code: "needed" } });
    }
  });

async function checkCorrection(trx: Trx, accountId: string, field: (typeof FIELDS)[number], value: string) {
  if (field === "name") return checkName("value", value);
  const check = await trx
    .selectFrom("verification")
    .where("accountId", "=", accountId)
    .where("kind", "=", CHECK_KIND[field])
    .where("revokedAt", "is", null)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (!check) {
    throw new AppError("BAD_REQUEST", {
      fields: { field: "There is no such number to correct" },
      problems: { field: { code: "wrong_choice" } },
    });
  }
}

export function deletion(app: FastifyInstance) {
  app.post("/me/data-requests", async (request, reply) => {
    const body = asked.parse(request.body);
    if (body.kind === "delete") {
      const { roles, withPasskey } = requireFresh(request);
      const works = roles.some((role) => role !== "member");
      if (works && env.STAFF_PASSKEY === "on" && !withPasskey) throw new AppError("PASSKEY_NEEDED");
    }
    let files: AfterCommit | undefined;
    if (body.kind === "correct" || body.kind === "nominate") {
      await limit(app.db, `data-request:${signedIn(request).id}`, FOR_STAFF_PER_DAY, 86_400);
    }
    const saved = await change(request, async (trx, person) => {
      if (body.kind === "delete" && person.roles.includes("admin")) await keepEnoughAdmins(trx, person.id);
      const open =
        (body.kind === "delete" || body.kind === "download") &&
        (await trx
          .selectFrom("dataRequest")
          .where("accountId", "=", person.id)
          .where("kind", "=", body.kind)
          .where("completedAt", "is", null)
          .select(["id", "dueAt"])
          .limit(1)
          .executeTakeFirst());
      if (body.kind === "correct") await checkCorrection(trx, person.id, body.field!, body.value!);
      const row =
        open ||
        (await trx
          .insertInto("dataRequest")
          .values({
            accountId: person.id,
            kind: body.kind,
            details: JSON.stringify({
              text: body.details,
              ...(body.kind === "correct" && { field: body.field, value: body.value }),
            }),
            dueAt: sql`now() + interval '30 days'`,
          })
          .returning(["id", "dueAt"])
          .executeTakeFirstOrThrow());
      if (body.kind !== "delete") return row;

      const { deleteAfter } = await trx
        .updateTable("account")
        .set({
          deleteAfter: sql<Date>`coalesce(delete_after, now() + make_interval(days => ${settings.deletionCancelDays}))`,
        })
        .where("id", "=", person.id)
        .returning("deleteAfter")
        .executeTakeFirstOrThrow();
      await trx.updateTable("session").set({ revokedAt: sql`now()` }).where("accountId", "=", person.id).execute();
      // The office goes on with its listings, whoever leaves.
      await leaveAnyOffice(trx, person.id);
      files = await hideAccount(trx, person.id);
      await notify(trx, person.id, "security", "deletion_started", `leaving:${row.id}:${Date.now()}`, {});
      await recordSecurity(trx, request, "account_deleted", person.id);
      return { ...row, deleteAfter };
    });
    await files?.();
    if (body.kind === "delete") forget(reply);
    return reply.status(201).send(saved);
  });
}

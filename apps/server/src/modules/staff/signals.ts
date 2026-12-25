import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { reason, refuseOwnCase } from "./shared.ts";

export function signals(app: FastifyInstance) {
  /** A signal only asks someone to look. Acting on the person is a separate, recorded step. */
  app.post("/staff/signals/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    // A signal that was wrong is kept as such, to correct the rules.
    const body = z.object({ reason, wrong: z.boolean().default(false) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("fraudSignal")
        .where("id", "=", id)
        .where("decidedAt", "is", null)
        .select("accountId")
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.accountId);
      await trx
        .updateTable("fraudSignal")
        .set({ decidedAt: now, decidedBy: person.id, note: body.reason, wasWrong: body.wrong })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "signal.seen", { type: "account", id: row.accountId }, body.reason, {
        signal: id,
        wrong: body.wrong,
      });
      return { id };
    });
  });

  /** How often the signals were wrong in the last three months, and whether one group is hit more often. */
  app.get("/staff/signals/review", async (request) => {
    staff(request, "admin");
    return asSystem(async () => {
      const { rows: kinds } = await sql<{ kind: string; raised: number; decided: number; wrong: number }>`
        select kind, count(*)::int as raised, count(decided_at)::int as decided, count(*) filter (where was_wrong)::int as wrong
        from fraud_signal where created_at > now() - interval '3 months' group by kind order by kind`.execute(app.db);
      const { rows: reasons } = await sql<{ reason: string; decided: number; wrong: number }>`
        select r as reason, count(*)::int as decided, count(*) filter (where was_wrong)::int as wrong
        from fraud_signal cross join lateral jsonb_array_elements_text(details -> 'reasons') as r
        where kind = 'linked_accounts' and decided_at > now() - interval '3 months' group by r order by r`.execute(
        app.db,
      );
      const { rows: groups } = await sql<{
        grouping: string;
        name: string;
        accounts: number;
        hit: number;
        wrong: number;
      }>`
        with sellers as (
          select a.id, a.language, (array_agg(o.seller_role::text order by o.created_at desc))[1] as role,
            exists (select 1 from fraud_signal s where s.account_id = a.id and s.created_at > now() - interval '3 months') as hit,
            exists (select 1 from fraud_signal s where s.account_id = a.id and s.created_at > now() - interval '3 months' and s.was_wrong) as wrong
          from account a join offer o on o.seller_id = a.id group by a.id)
        select 'language' as grouping, language as name, count(*)::int as accounts, count(*) filter (where hit)::int as hit,
          count(*) filter (where wrong)::int as wrong from sellers group by language
        union all
        select 'role', role, count(*)::int, count(*) filter (where hit)::int, count(*) filter (where wrong)::int from sellers group by role
        order by 1, 2`.execute(app.db);
      const last = await app.db
        .selectFrom("auditEvent")
        .where("action", "=", "signal.review")
        .select(["recordedAt", "reason"])
        .orderBy("recordedAt", "desc")
        .limit(1)
        .executeTakeFirst();
      const due = !last || Date.now() - last.recordedAt.valueOf() > 92 * 86_400_000;
      // A share of a few accounts says nothing about a group.
      return { kinds, reasons, groups: groups.filter(({ accounts }) => accounts >= 10), last: last ?? null, due };
    });
  });

  app.post("/staff/signals/review", async (request) => {
    staff(request, "admin");
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await audit(trx, person.id, "signal.review", { type: "signal", id: null }, body.reason);
      return { reviewed: true };
    });
  });
}

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, languageOf, limit, type Person, signedIn } from "../../http.ts";
import { officeFor, sellsAs } from "../../office.ts";
import { cursor, page } from "../../pages.ts";
import { settings } from "../../settings.ts";
import { csv } from "./csv.ts";
import { countWaiting, listLeads, mine } from "./list.ts";

const STATES = ["new", "answered", "visit", "price", "closed"] as const;
const REASONS = ["sold", "let", "not_interested", "no_answer", "other"] as const;
const REMIND_DAYS = 365;
const WEEKS = 12;

/** The chat, if this person is on its seller's side. Row rules hide notes from everybody else too. */
async function sellerOf(trx: Trx, person: Person, id: string) {
  const row = await trx
    .selectFrom("conversation")
    .where("id", "=", id)
    .where(mine(person.id))
    .select("id")
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
}

const remindAt = z.iso.datetime({ offset: true }).transform((value, ctx) => {
  const time = new Date(value);
  const ahead = time.getTime() - Date.now();
  if (ahead <= 0 || ahead > REMIND_DAYS * 86_400_000) {
    ctx.addIssue({
      code: "custom",
      message: `Choose a time in the next ${REMIND_DAYS} days`,
      params: { code: ahead <= 0 ? "time_past" : "time_soon", values: { days: REMIND_DAYS } },
    });
    return z.NEVER;
  }
  return time;
});

interface Week {
  from: string;
  views: number;
  saves: number;
  contacts: number;
  visits: number;
}

/** The last twelve weeks of the offers that `which` names, weeks without anything too. */
async function weeks(trx: Trx, which: ReturnType<typeof sql>) {
  const { rows } = await sql<Week>`
    select w::date as from, coalesce(sum(d.views), 0)::int as views, coalesce(sum(d.saves), 0)::int as saves,
      coalesce(sum(d.contacts), 0)::int as contacts, coalesce(sum(d.visits), 0)::int as visits
    from generate_series(date_trunc('week', current_date) - make_interval(weeks => ${WEEKS - 1}),
      date_trunc('week', current_date), interval '1 week') w
    left join (select * from offer_day where offer_id in (select offer.id from offer where ${which})) d
      on d.day >= w::date and d.day < w::date + 7
    group by w order by w`.execute(trx);
  const total = { views: 0, saves: 0, contacts: 0, visits: 0 };
  for (const week of rows) for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += week[key];
  return { weeks: rows, total };
}

export function routes(app: FastifyInstance) {
  const { db } = app;

  const listInput = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    after: cursor.optional(),
    state: z.enum(STATES).optional(),
    waits: z.literal("1").optional(),
    responsible: z.uuid().optional(),
  });

  app.get("/leads", async (request) => {
    const person = signedIn(request);
    const { limit: size, waits, ...filters } = listInput.parse(request.query);
    return asAccount(db, person.id, async (trx) => {
      const rows = await listLeads(trx, person.id, size + 1, { ...filters, waits: Boolean(waits) });
      const office = await officeFor(trx, "chat");
      const people = office
        ? (
            await sql<{ id: string; name: string }>`
              select distinct a.id, a.display_name as name from conversation join account a on a.id = conversation.seller_id
              where ${mine(person.id)} and conversation.organisation_id = ${office} order by name`.execute(trx)
          ).rows
        : [];
      return {
        ...page(rows, size),
        waiting: await countWaiting(trx, person.id, filters.responsible),
        people,
      };
    });
  });

  app.put("/leads/:id/state", { config: { who: "restricted" } }, async (request) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({ state: z.enum(STATES), closedReason: z.enum(REASONS).optional() })
      .superRefine((value, ctx) => {
        if ((value.state === "closed") === Boolean(value.closedReason)) return;
        ctx.addIssue({
          code: "custom",
          path: ["closedReason"],
          message: "A closed enquiry has a reason, and only a closed one",
          params: { code: value.state === "closed" ? "reason_needed" : "wrong_choice" },
        });
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      await sellerOf(trx, person, id);
      const next = {
        state: body.state,
        closedReason: body.closedReason ?? null,
        byHand: true,
        changedBy: person.id,
        changedAt: new Date(),
      };
      await trx
        .insertInto("lead")
        .values({ conversationId: id, ...next })
        .onConflict((conflict) => conflict.column("conversationId").doUpdateSet(next))
        .execute();
      return { state: next.state, closedReason: next.closedReason, byHand: true };
    });
  });

  /** The state follows the chat again, from the next run of the clock. */
  app.delete("/leads/:id/state", { config: { who: "restricted" } }, async (request) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      await sellerOf(trx, person, id);
      await trx.updateTable("lead").set({ byHand: false }).where("conversationId", "=", id).execute();
      return { byHand: false };
    });
  });

  const notes = (trx: Trx) =>
    trx
      .selectFrom("leadNote")
      .innerJoin("account", "account.id", "leadNote.authorId")
      .select([
        "leadNote.id",
        "leadNote.body",
        "leadNote.remindAt",
        "leadNote.doneAt",
        "leadNote.createdAt",
        "account.displayName as author",
      ]);

  app.get("/leads/:id/notes", async (request) => {
    const person = signedIn(request);
    const { id } = idParam.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      await sellerOf(trx, person, id);
      const items = await notes(trx)
        .where("leadNote.conversationId", "=", id)
        .orderBy("leadNote.createdAt")
        .orderBy("leadNote.id")
        .execute();
      return { items };
    });
  });

  app.post("/leads/:id/notes", { config: { who: "restricted" } }, async (request, reply) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({ body: z.string().trim().min(1).max(2000), remindAt: remindAt.optional() })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      await sellerOf(trx, person, id);
      await lock(trx, `notes|${id}`);
      const { count } = await trx
        .selectFrom("leadNote")
        .where("conversationId", "=", id)
        .select(sql<number>`count(*)::int`.as("count"))
        .executeTakeFirstOrThrow();
      const most = settings.leads.notesPerLead;
      if (count >= most) {
        throw new AppError("BAD_REQUEST", {
          fields: { body: `Choose at most ${most}` },
          problems: { body: { code: "too_many", values: { most } } },
        });
      }
      const made = await trx
        .insertInto("leadNote")
        .values({ conversationId: id, authorId: person.id, body: body.body, remindAt: body.remindAt ?? null })
        .returning("id")
        .executeTakeFirstOrThrow();
      return notes(trx).where("leadNote.id", "=", made.id).executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });

  /** Row rules leave only the notes of chats that this person answers for. */
  app.post("/leads/notes/:id/done", { config: { who: "restricted" } }, async (request, reply) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    await change(request, async (trx) => {
      const done = await trx
        .updateTable("leadNote")
        .set({ doneAt: sql<Date>`coalesce(done_at, now())` })
        .where("id", "=", id)
        .returning("id")
        .executeTakeFirst();
      if (!done) throw new AppError("NOT_FOUND");
    });
    return reply.status(204).send();
  });

  app.delete("/leads/notes/:id", { config: { who: "restricted" } }, async (request, reply) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    await change(request, async (trx) => {
      const gone = await trx.deleteFrom("leadNote").where("id", "=", id).returning("id").executeTakeFirst();
      if (!gone) throw new AppError("NOT_FOUND");
    });
    return reply.status(204).send();
  });

  app.get("/leads/export", async (request, reply) => {
    const person = signedIn(request);
    await limit(db, `leads-export:${person.id}`, 20, 3600);
    const rows = await asAccount(db, person.id, (trx) => listLeads(trx, person.id, settings.leads.exportRows, {}));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="enquiries.csv"')
      .header("cache-control", "no-store")
      .send(csv(rows, languageOf(request)));
  });

  app.get("/me/results", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, (trx) => weeks(trx, sql`${sellsAs("offer", person.id, "numbers")}`));
  });

  app.get("/me/results/:id", async (request) => {
    const person = signedIn(request);
    const { id } = idParam.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", id)
        .select(["sellerId", "organisationId"])
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      if (offer.sellerId !== person.id) {
        const { rows } = await sql<{ id: string | null }>`select my_office() as id`.execute(trx);
        if (!offer.organisationId || offer.organisationId !== rows[0]!.id) {
          throw new AppError("NOT_FOUND");
        }
        if (offer.organisationId !== (await officeFor(trx, "numbers"))) throw new AppError("OFFICE_RIGHT");
      }
      return weeks(trx, sql`offer.id = ${id}`);
    });
  });
}

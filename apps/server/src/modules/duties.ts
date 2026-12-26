import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../acting.ts";
import { audit } from "../audit.ts";
import { decrypt } from "../crypto.ts";
import { asAccount, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, idParam, type Person, signedIn, staff } from "../http.ts";
import { notify } from "../notify.ts";
import { exactTime, page } from "../pages.ts";
import { sellerChanged } from "../public-change.ts";
import { setStatus } from "../publishing.ts";
import { recordSecurity } from "../security.ts";
import { settings } from "../settings.ts";
import { type AfterCommit, keepForOrder } from "../take-down.ts";
import { askSecondPerson } from "./staff.ts";

const SECURITY_PAGE = 200;
const reason = z.string().trim().min(5).max(2000);
const past = z.iso.datetime({ offset: true }).transform((text, ctx) => {
  const date = new Date(text);
  if (date.getTime() > Date.now() + 60_000) ctx.addIssue({ code: "custom", message: "This time has not come yet" });
  return date;
});

const SUBJECTS = [
  "offer",
  "media",
  "property",
  "account",
  "conversation",
  "review",
  "locality_review",
  "other",
] as const;

/** Everyone whose records an order touches. */
async function peopleIn(trx: Trx, type: (typeof SUBJECTS)[number], id: string | null): Promise<string[]> {
  if (!id || type === "other") return [];
  if (type === "account") return [id];
  if (type === "review") {
    const row = await trx
      .selectFrom("review")
      .where("id", "=", id)
      .select(["authorId", "subjectId"])
      .executeTakeFirst();
    return row ? [row.authorId, row.subjectId] : [];
  }
  if (type === "locality_review") {
    const row = await trx.selectFrom("localityReview").where("id", "=", id).select("authorId").executeTakeFirst();
    return row ? [row.authorId] : [];
  }
  if (type === "conversation") {
    // Row rules hide the chat itself from the reviewer. Only its two members are needed.
    const { rows } = await sql<{ id: string }>`select member as id from members_of(${id}::uuid) member`.execute(trx);
    return rows.map((row) => row.id);
  }
  const offers = trx.selectFrom("offer").select("offer.sellerId").distinct();
  const rows = await (type === "offer"
    ? offers.where("offer.id", "=", id)
    : type === "property"
      ? offers.where("offer.propertyId", "=", id)
      : offers.innerJoin("media", "media.offerId", "offer.id").where("media.id", "=", id)
  ).execute();
  return rows.map((row) => row.sellerId);
}

async function openOrder(trx: Trx, id: string) {
  const row = await trx.selectFrom("legalOrder").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** An order is not for the person it is about, so that nobody is warned by it or steers it. */
export async function isAbout(trx: Trx, person: Person, order: { subjectType: string; subjectId: string | null }) {
  return (await peopleIn(trx, order.subjectType as (typeof SUBJECTS)[number], order.subjectId)).includes(person.id);
}

async function hold(trx: Trx, person: Person, orderId: string, accountIds: string[], why: string) {
  if (!accountIds.length) return;
  await trx
    .insertInto("legalHold")
    .values(accountIds.map((accountId) => ({ orderId, accountId })))
    .onConflict((conflict) =>
      conflict.columns(["orderId", "accountId"]).doUpdateSet({ releasedAt: null, releasedBy: null }),
    )
    .execute();
  for (const id of accountIds) await audit(trx, person.id, "hold.start", { type: "account", id }, why, { orderId });
}

/** Duties to courts, authorities and people whose data was affected. */
export async function duties(app: FastifyInstance) {
  const { db } = app;

  // Orders --------------------------------------------------------------------

  app.get("/staff/orders", async (request) => {
    const person = staff(request, "reviewer");
    const { all } = z.object({ all: z.stringbool().default(false) }).parse(request.query);
    const items = await asAccount(db, person.id, async (trx) => {
      await audit(trx, person.id, "order.read", { type: "order", id: null }, null);
      const rows = await trx
        .selectFrom("legalOrder")
        .$if(!all, (query) => query.where("decidedAt", "is", null))
        .selectAll()
        .select((eb) => [
          sql<
            { accountId: string; name: string }[]
          >`(select coalesce(jsonb_agg(jsonb_build_object('accountId', h.account_id, 'name', a.display_name)), '[]')
             from legal_hold h join account a on a.id = h.account_id
             where h.order_id = ${eb.ref("legalOrder.id")} and h.released_at is null)`.as("holds"),
        ])
        .orderBy(sql`decided_at is not null`)
        .orderBy("dueAt")
        .limit(100)
        .execute();
      const shown = [];
      for (const row of rows) {
        const held = row.holds.some(({ accountId }) => accountId === person.id);
        if (!held && !(await isAbout(trx, person, row))) shown.push(row);
      }
      return shown;
    });
    return { items };
  });

  app.post("/staff/orders", async (request, reply) => {
    staff(request, "reviewer");
    const body = z
      .strictObject({
        kind: z.enum(["court", "government", "police", "regulator"]),
        authority: z.string().trim().min(3).max(200),
        reference: z.string().trim().min(1).max(200),
        demand: z.string().trim().min(5).max(5000),
        subjectType: z.enum(SUBJECTS),
        subjectId: z.uuid().nullable().default(null),
        secret: z.boolean().default(false),
        receivedAt: past,
        /** Hours the order gives. Without it the shortest legal time counts. */
        hours: z.number().min(0.5).max(2160).default(settings.orderHours),
        keepSafe: z.boolean().default(true),
      })
      .refine((value) => value.subjectType === "other" || value.subjectId, "Say what the order is about")
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const people = await peopleIn(trx, body.subjectType, body.subjectId);
      if (body.subjectType !== "other" && !people.length) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("legalOrder")
        .values({
          kind: body.kind,
          authority: body.authority,
          reference: body.reference,
          demand: body.demand,
          subjectType: body.subjectType,
          subjectId: body.subjectType === "other" ? null : body.subjectId,
          secret: body.secret,
          receivedAt: body.receivedAt,
          dueAt: new Date(body.receivedAt.getTime() + body.hours * 3_600_000),
          recordedBy: person.id,
        })
        .returning(["id", "number", "dueAt"])
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        person.id,
        "order.record",
        { type: "order", id: row.id },
        `${body.authority}, ${body.reference}`,
      );
      if (body.keepSafe) await hold(trx, person, row.id, people, "Kept for an order");
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/orders/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({ action: z.enum(["removed", "information_given", "kept_safe", "refused"]), outcome: reason })
      .parse(request.body);
    // Files move only after the order is saved.
    let moveFiles: AfterCommit = async () => {};
    const decided = await change(request, async (trx, person) => {
      const order = await openOrder(trx, id);
      if (order.decidedAt) throw new AppError("WRONG_STEP");
      const people = await peopleIn(trx, order.subjectType as (typeof SUBJECTS)[number], order.subjectId);
      if (people.includes(person.id)) throw new AppError("NOT_ALLOWED");

      if (body.action === "removed") {
        const subject = order.subjectId;
        // The author or the seller reads this reason, and may not learn of a secret order.
        const why = order.secret ? "other" : "legal_order";
        if (order.subjectType === "media") {
          moveFiles = await keepForOrder(trx, subject!, { secret: order.secret });
        } else if (order.subjectType === "review") {
          const review = await trx
            .updateTable("review")
            .set({ hiddenReason: why, hiddenAt: now, hiddenBy: person.id })
            .where("id", "=", subject!)
            .returning("subjectId")
            .executeTakeFirstOrThrow();
          await sellerChanged(trx, review.subjectId);
          await audit(trx, person.id, "review.remove", { type: "review", id: subject! }, body.outcome, { orderId: id });
        } else if (order.subjectType === "locality_review") {
          await trx
            .updateTable("localityReview")
            .set({ state: "hidden", hiddenReason: why, decidedBy: person.id, decidedAt: now })
            .where("id", "=", subject!)
            .execute();
          await audit(
            trx,
            person.id,
            "locality_review.remove",
            { type: "locality_review", id: subject! },
            body.outcome,
            {
              orderId: id,
            },
          );
        } else if (order.subjectType === "offer" || order.subjectType === "property") {
          const offers = await trx
            .selectFrom("offer")
            .where(order.subjectType === "offer" ? "id" : "propertyId", "=", subject)
            .where("status", "!=", "removed")
            .select(["id", "sellerId"])
            .orderBy("id")
            .execute();
          for (const offer of offers) {
            await setStatus(trx, offer.id, "removed", order.secret ? "other" : "legal_order");
            await audit(trx, person.id, "offer.remove", { type: "offer", id: offer.id }, body.outcome, { orderId: id });
          }
        } else {
          // An account is closed through the step that needs two people.
          throw new AppError("BAD_REQUEST", { fields: { action: "Suspend an account on the People page" } });
        }
      }
      const saved = await trx
        .updateTable("legalOrder")
        .set({ action: body.action, outcome: body.outcome, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .returning(["id", "action", "decidedAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, `order.${body.action}`, { type: "order", id }, body.outcome);
      if (!order.secret && body.action !== "refused") {
        for (const accountId of people) await notify(trx, accountId, "security", "legal_order", `order:${id}`);
      }
      return saved;
    });
    await moveFiles();
    return decided;
  });

  /** What it removed stays away until an administrator approves this. Nothing comes back by itself. */
  app.post("/staff/orders/:id/lift", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.strictObject({ reference: z.string().trim().min(1).max(200), reason }).parse(request.body);
    const asked = await change(request, async (trx, person) => {
      const order = await openOrder(trx, id);
      if (await isAbout(trx, person, order)) throw new AppError("NOT_ALLOWED");
      if (order.action !== "removed" || order.liftedAt) throw new AppError("WRONG_STEP");
      const waiting = await trx
        .selectFrom("staffApproval")
        .where("action", "=", "order.lift")
        .where("subjectId", "=", id)
        .where("decision", "is", null)
        .where("endsAt", ">", now)
        .select("id")
        .executeTakeFirst();
      if (waiting) throw new AppError("WRONG_STEP");
      await trx.updateTable("legalOrder").set({ liftReference: body.reference }).where("id", "=", id).execute();
      // The administrator reads the reason, so it names the new order.
      return askSecondPerson(trx, person, "order.lift", "order", id, `${body.reference}: ${body.reason}`);
    });
    return reply.status(201).send(asked);
  });

  app.post("/staff/orders/:id/holds", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.strictObject({ accountId: z.uuid(), reason }).parse(request.body);
    await change(request, async (trx, person) => {
      const order = await openOrder(trx, id);
      if (body.accountId === person.id || (await isAbout(trx, person, order))) throw new AppError("NOT_ALLOWED");
      const account = await trx.selectFrom("account").where("id", "=", body.accountId).select("id").executeTakeFirst();
      if (!account) throw new AppError("NOT_FOUND");
      await hold(trx, person, id, [account.id], body.reason);
    });
    return reply.status(201).send({ id });
  });

  /** Ending a hold lets evidence be deleted, so it is not for the person who recorded the order. */
  app.delete("/staff/orders/:id/holds/:accountId", async (request, reply) => {
    staff(request, "reviewer");
    const { id, accountId } = z.object({ id: z.uuid(), accountId: z.uuid() }).parse(request.params);
    await change(request, async (trx, person) => {
      const order = await openOrder(trx, id);
      if (order.recordedBy === person.id) throw new AppError("SECOND_PERSON");
      const people = await peopleIn(trx, order.subjectType as (typeof SUBJECTS)[number], order.subjectId);
      if ([accountId, ...people].includes(person.id)) throw new AppError("NOT_ALLOWED");
      const ended = await trx
        .updateTable("legalHold")
        .set({ releasedAt: now, releasedBy: person.id })
        .where("orderId", "=", id)
        .where("accountId", "=", accountId)
        .where("releasedAt", "is", null)
        .returning("accountId")
        .executeTakeFirst();
      if (!ended) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "hold.end", { type: "account", id: accountId }, null, { orderId: id });
    });
    return reply.status(204).send();
  });

  // Incidents -----------------------------------------------------------------

  app.get("/staff/incidents", async (request) => {
    const person = staff(request, "admin");
    const items = await asAccount(db, person.id, async (trx) => {
      await audit(trx, person.id, "incident.read", { type: "incident", id: null }, null);
      return trx
        .selectFrom("dataIncident")
        .selectAll()
        .select((eb) => [
          sql<number>`(select count(*) from data_incident_person where incident_id = ${eb.ref("dataIncident.id")})::int`.as(
            "people",
          ),
          sql<number>`(select count(*) from data_incident_person where incident_id = ${eb.ref("dataIncident.id")} and told_at is not null)::int`.as(
            "told",
          ),
        ])
        .orderBy(sql`closed_at is not null`)
        .orderBy("noticedAt", "desc")
        .limit(100)
        .execute();
    });
    return { items };
  });

  app.post("/staff/incidents", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .strictObject({
        title: z.string().trim().min(5).max(200),
        whatHappened: z.string().trim().min(5).max(10_000),
        severity: z.enum(["low", "medium", "high"]),
        personalData: z.boolean(),
        noticedAt: past,
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const after = (hours: number) => new Date(body.noticedAt.getTime() + hours * 3_600_000);
      const row = await trx
        .insertInto("dataIncident")
        .values({
          ...body,
          certInDue: after(settings.incident.certInHours),
          boardDue: after(settings.incident.boardHours),
          openedBy: person.id,
        })
        .returning(["id", "number", "certInDue", "boardDue"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "incident.open", { type: "incident", id: row.id }, body.title);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.patch("/staff/incidents/:id", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const text = (least: number, most: number) => z.string().trim().min(least).max(most);
    const body = z
      .strictObject({
        whatHappened: text(5, 10_000),
        severity: z.enum(["low", "medium", "high"]),
        personalData: z.boolean(),
        certInToldAt: past,
        certInReference: text(1, 200),
        boardToldAt: past,
        boardReportAt: past,
        boardReference: text(1, 200),
        messageEn: text(20, 5000),
        messageHi: text(20, 5000),
      })
      .partial()
      .refine((value) => Object.keys(value).length > 0, "Nothing to change")
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openIncident(trx, id);
      // People were told these words, so they may not change afterwards.
      if (row.tellPeopleAt && (body.messageEn || body.messageHi)) throw new AppError("WRONG_STEP");
      const saved = await trx
        .updateTable("dataIncident")
        .set(body)
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "incident.change", { type: "incident", id }, null, { fields: Object.keys(body) });
      return saved;
    });
  });

  app.post("/staff/incidents/:id/people", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z
      .union([
        z.strictObject({ accountIds: z.array(z.uuid()).min(1).max(1000) }),
        z.strictObject({ from: past, to: past }).refine((value) => value.from < value.to, "The period is empty"),
      ])
      .parse(request.body);
    return change(request, async (trx, person) => {
      const incident = await openIncident(trx, id);
      if (incident.tellPeopleAt) throw new AppError("WRONG_STEP");
      const chosen =
        "accountIds" in body
          ? sql`select id from account where id = any(${body.accountIds}::uuid[])`
          : sql`select distinct account_id from session where created_at <= ${body.to} and coalesce(revoked_at, expires_at) >= ${body.from}`;
      const added = await asSystem(() =>
        sql`
        insert into data_incident_person (incident_id, account_id) select ${id}::uuid, person.id from (${chosen}) as person(id)
        on conflict do nothing`.execute(trx),
      );
      const count = Number(added.numAffectedRows ?? 0);
      await audit(trx, person.id, "incident.people", { type: "incident", id }, null, { added: count });
      return { added: count };
    });
  });

  /** The worker tells everyone on the list. Each person hears once. */
  app.post("/staff/incidents/:id/tell", async (request, reply) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const saved = await change(request, async (trx, person) => {
      const row = await openIncident(trx, id);
      const listed = await trx
        .selectFrom("dataIncidentPerson")
        .where("incidentId", "=", id)
        .select("accountId")
        .limit(1)
        .executeTakeFirst();
      if (row.tellPeopleAt || !row.messageEn || !row.messageHi || !listed) throw new AppError("WRONG_STEP");
      await trx.updateTable("dataIncident").set({ tellPeopleAt: now }).where("id", "=", id).execute();
      await audit(trx, person.id, "incident.tell", { type: "incident", id }, null);
      return { id };
    });
    return reply.status(202).send(saved);
  });

  app.post("/staff/incidents/:id/close", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z.strictObject({ lessons: z.string().trim().min(20).max(5000) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openIncident(trx, id);
      // The law asks for both, so the register does not close without them.
      if (row.personalData && !(row.boardReportAt && row.tellPeopleAt)) {
        throw new AppError("BAD_REQUEST", { fields: { incident: "Tell the people and report to the Board first" } });
      }
      await trx
        .updateTable("dataIncident")
        .set({ closedAt: now, lessons: body.lessons })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "incident.close", { type: "incident", id }, body.lessons);
      return { id };
    });
  });

  app.get("/me/incidents", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const { rows } = await sql<{
        number: number;
        noticedAt: Date;
        toldAt: Date;
        messageEn: string;
        messageHi: string;
      }>`select * from my_incidents()`.execute(trx);
      return { items: rows };
    });
  });

  // Security log ----------------------------------------------------------------

  app.post("/staff/security-events", async (request) => {
    staff(request, "admin");
    const body = z
      .strictObject({
        accountId: z.uuid(),
        reason,
        /** `next` of the page before: the time and number of its last event. */
        before: z
          .string()
          .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z_\d{1,18}$/)
          .optional(),
      })
      .parse(request.body);
    const [at, number] = body.before?.split("_") ?? [];
    return change(request, async (trx, person) => {
      await audit(trx, person.id, "security.read", { type: "account", id: body.accountId }, body.reason);
      const rows = await trx
        .selectFrom("securityEvent")
        .where("accountId", "=", body.accountId)
        .$if(at !== undefined, (query) =>
          query.where(sql<boolean>`(recorded_at, id) < (${at}::timestamptz, ${number}::bigint)`),
        )
        .select(["kind", "address", "device", "details", "recordedAt"])
        .select([sql<string>`id::text`.as("id"), exactTime("recordedAt").as("cursorAt")])
        .orderBy("recordedAt", "desc")
        .orderBy("id", "desc")
        .limit(SECURITY_PAGE + 1)
        .execute();
      return page(rows, SECURITY_PAGE);
    });
  });

  // Nominee ---------------------------------------------------------------------

  app.post("/staff/accounts/:id/nominee", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const body = z.strictObject({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const { rows } = await sql<{
        name: string;
        relation: string;
        contact: Buffer;
        updatedAt: Date;
      }>`select * from nominee_of(${id}::uuid)`.execute(trx);
      const row = rows[0];
      if (!row) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "nominee.read", { type: "account", id }, body.reason);
      await recordSecurity(trx, request, "nominee_read", person.id, { accountId: id });
      return { ...row, contact: decrypt(row.contact) };
    });
  });
}

async function openIncident(trx: Trx, id: string) {
  const row = await trx.selectFrom("dataIncident").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  if (row.closedAt) throw new AppError("WRONG_STEP");
  return row;
}

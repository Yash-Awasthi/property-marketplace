/** Money that arrives and goes back: each step once, whoever tells us of it and however often. */
import { type Db, lock, now, sql, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import { beginOrder, endPaidPlaces } from "./fee-orders.ts";
import { notify, tellAdmins } from "./notify.ts";
import { company, dayList, type Entry, paymentState, refundState, sendRefund } from "./payment-company.ts";
import { settings } from "./settings.ts";

export interface BillTo {
  name: string;
  stateCode: string;
  taxNumber?: string;
}

/** The next number of a series. The row stays locked until the invoice is saved, so no number is lost. */
async function nextNumber(trx: Trx, kind: "INV" | "CRN") {
  // The tax year begins in April. With the number this is 16 signs, the most that is allowed.
  const { rows } = await sql<{ series: string; serial: number }>`
    insert into invoice_series (name, last)
    values (${kind}::text || '-' || extract(year from now() at time zone 'Asia/Kolkata' - interval '3 months'), 1)
    on conflict (name) do update set last = invoice_series.last + 1
    returning name as series, last as serial`.execute(trx);
  const { series, serial } = rows[0]!;
  return { series, serial, number: `${series}-${String(serial).padStart(7, "0")}` };
}

/** The tax inside a price: one tax for another state, two halves for our own. */
export function splitTax(totalPaise: number, percent: number, sameState: boolean) {
  const netPaise = Math.round((totalPaise * 100) / (100 + percent));
  const tax = totalPaise - netPaise;
  const half = Math.floor(tax / 2);
  return sameState
    ? { netPaise, centralPaise: half, statePaise: tax - half, jointPaise: 0 }
    : { netPaise, centralPaise: 0, statePaise: 0, jointPaise: tax };
}

async function invoice(
  trx: Trx,
  payment: {
    id: string;
    accountId: string;
    amountPaise: number;
    billTo: unknown;
    subscriptionId: string | null;
    feeOrderId: string | null;
  },
) {
  const { displayName } = await trx
    .selectFrom("account")
    .where("id", "=", payment.accountId)
    .select("displayName")
    .executeTakeFirstOrThrow();
  const plan = payment.subscriptionId
    ? await trx
        .selectFrom("subscription")
        .where("id", "=", payment.subscriptionId)
        .select(sql<number>`(terms_copy ->> 'taxPercent')::float8`.as("percent"))
        .executeTakeFirst()
    : payment.feeOrderId
      ? await trx
          .selectFrom("feeOrder")
          .where("id", "=", payment.feeOrderId)
          .select(sql<number>`tax_percent::float8`.as("percent"))
          .executeTakeFirst()
      : null;
  const taxPercent = plan?.percent ?? settings.tax.advertPercent;
  const bill = (payment.billTo as BillTo | null) ?? { name: displayName, stateCode: settings.tax.homeState };
  const { series, serial, number } = await nextNumber(trx, "INV");
  await trx
    .insertInto("taxInvoice")
    .values({
      kind: "invoice",
      paymentId: payment.id,
      series,
      serial,
      number,
      buyerName: bill.name,
      buyerTaxNumber: bill.taxNumber ?? null,
      placeOfSupply: bill.stateCode,
      taxPercent,
      totalPaise: payment.amountPaise,
      ...splitTax(payment.amountPaise, taxPercent, bill.stateCode === settings.tax.homeState),
    })
    .execute();
  return number;
}

/** The invoice stays as it is. Money that went back gets a note of its own. */
async function creditNote(trx: Trx, refund: { id: string; paymentId: string; amountPaise: number }) {
  const first = await trx
    .selectFrom("taxInvoice")
    .where("paymentId", "=", refund.paymentId)
    .where("kind", "=", "invoice")
    .select(["buyerName", "buyerTaxNumber", "placeOfSupply", "taxPercent"])
    .executeTakeFirst();
  if (!first) return;
  const { series, serial, number } = await nextNumber(trx, "CRN");
  await trx
    .insertInto("taxInvoice")
    .values({
      ...first,
      kind: "credit_note",
      paymentId: refund.paymentId,
      refundId: refund.id,
      series,
      serial,
      number,
      totalPaise: refund.amountPaise,
      ...splitTax(refund.amountPaise, Number(first.taxPercent), first.placeOfSupply === settings.tax.homeState),
    })
    .execute();
}

export async function askRefund(trx: Trx, paymentId: string, amountPaise: number, reason: string, automatic = true) {
  return trx
    .insertInto("refund")
    .values({ paymentId, amountPaise, reason, automatic, dueAt: sql`now() + interval '7 days'` })
    .returning(["id", "status", "dueAt"])
    .executeTakeFirstOrThrow();
}

/** A plan ends when all of its money goes back. What was bought to follow it begins so much earlier. */
export async function endPlan(trx: Trx, paymentId: string): Promise<void> {
  await endPaidPlaces(trx, paymentId);
  const plan = await trx
    .selectFrom("payment")
    .innerJoin("subscription", "subscription.id", "payment.subscriptionId")
    .where("payment.id", "=", paymentId)
    .where("payment.secondOf", "is", null)
    .where("subscription.endsAt", ">", now)
    .where(
      sql<boolean>`payment.amount_paise = (select sum(amount_paise) from refund r where r.payment_id = payment.id and r.status <> 'failed')`,
    )
    .select(["subscription.id", "subscription.accountId"])
    .executeTakeFirst();
  if (!plan) return;
  await lock(trx, `plans|${plan.accountId}`);
  await sql`
    with gone as (select id, account_id, plan_id, ends_at, ends_at - greatest(now(), starts_at) as days
      from subscription where id = ${plan.id}),
    next as (update subscription s set starts_at = s.starts_at - gone.days, ends_at = s.ends_at - gone.days
      from gone where s.account_id = gone.account_id and s.plan_id = gone.plan_id and s.id <> gone.id
        and s.starts_at >= gone.ends_at)
    update subscription set cancelled_at = coalesce(cancelled_at, now()), ends_at = now(),
      starts_at = least(starts_at, now() - interval '1 microsecond') where id = ${plan.id}`.execute(trx);
}

/** Gives back what an advert did not use. */
export async function refundUnused(trx: Trx, campaignId: string, reason: string) {
  const { rows } = await sql<{ id: string; rest: number }>`
    select p.id, (p.amount_paise - c.spent_paise - coalesce((select sum(amount_paise) from refund r
      where r.payment_id = p.id), 0))::float8 as rest
    from payment p join campaign c on c.id = p.campaign_id
    where c.id = ${campaignId} and p.status = 'paid' and p.second_of is null for update of p`.execute(trx);
  // A company sends no sum below one rupee.
  if (rows[0] && rows[0].rest >= 100) await askRefund(trx, rows[0].id, rows[0].rest, reason);
}

/**
 * What was bought begins now, and a plan that is bought again before it ends when the days that are left are
 * over. False when it was taken back before the money came.
 */
async function begin(
  trx: Trx,
  payment: { accountId: string; subscriptionId: string | null; campaignId: string | null; feeOrderId: string | null },
) {
  if (payment.feeOrderId) return beginOrder(trx, payment.feeOrderId);
  if (payment.subscriptionId) {
    // Two orders paid at the same moment follow each other too.
    await lock(trx, `plans|${payment.accountId}`);
    const { rows } = await sql`
      with start as (
        select s.id, greatest(now(), (
          select max(o.ends_at) from subscription o join payment p on p.subscription_id = o.id
          where o.account_id = s.account_id and o.plan_id = s.plan_id and o.id <> s.id and o.cancelled_at is null
            and p.status = 'paid' and p.second_of is null)) as at
        from subscription s where s.id = ${payment.subscriptionId} and s.cancelled_at is null)
      update subscription s set starts_at = start.at, ends_at = start.at
        + make_interval(days => coalesce((s.terms_copy ->> 'days')::int, extract(day from s.ends_at - s.starts_at)::int))
      from start where s.id = start.id returning s.id`.execute(trx);
    return rows.length > 0;
  }
  // An advert of a listing that left the site since is over before it began.
  const { rows } = await sql<{ status: string }>`
    update campaign c set status = case when c.business_id is not null or exists (select 1 from offer o where o.id = c.offer_id and o.status = 'live')
      then 'checking' else 'ended' end
    where c.id = ${payment.campaignId} and c.status = 'draft' returning c.status`.execute(trx);
  return rows[0]?.status === "checking";
}

export interface PaymentNews {
  paid: boolean;
  reference: string;
  amountPaise: number;
  reason?: string | null;
}

export async function settlePayment(trx: Trx, id: string, news: PaymentNews): Promise<void> {
  const payment = await trx.selectFrom("payment").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
  if (!payment) return;
  if (payment.status === "paid") {
    // A late "failed" must never undo a payment that arrived.
    if (!news.paid || news.reference === payment.providerReference) return;
    const second = await trx
      .insertInto("payment")
      .values({
        accountId: payment.accountId,
        subscriptionId: payment.subscriptionId,
        campaignId: payment.campaignId,
        feeOrderId: payment.feeOrderId,
        supplier: payment.supplier,
        amountPaise: news.amountPaise,
        status: "paid",
        paidAt: now,
        providerReference: news.reference,
        secondOf: payment.id,
      })
      .onConflict((conflict) => conflict.column("providerReference").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (second) await askRefund(trx, second.id, news.amountPaise, "The same order was paid twice");
    return;
  }
  if (payment.amountPaise !== news.amountPaise) throw new AppError("BAD_REQUEST");
  if (!news.paid) {
    if (payment.status === "failed") return;
    await trx
      .updateTable("payment")
      .set({ status: "failed", providerReference: news.reference, failedReason: news.reason ?? null })
      .where("id", "=", id)
      .execute();
    await notify(trx, payment.accountId, "offers", "payment_failed", `payment:${id}:${news.reference}`, {
      paymentId: id,
    });
    return;
  }
  const invoiceNumber = await invoice(trx, payment);
  await trx
    .updateTable("payment")
    .set({ status: "paid", providerReference: news.reference, paidAt: now, invoiceNumber, failedReason: null })
    .where("id", "=", id)
    .execute();
  await notify(trx, payment.accountId, "offers", "payment_received", `payment:${id}`, { paymentId: id });
  if (!(await begin(trx, payment))) {
    await askRefund(trx, id, payment.amountPaise, "The order was cancelled before the money arrived");
  }
}

const TRIES = 5;

interface RefundNews {
  done: boolean;
  reference: string | null;
  reason?: string | null;
  /** Set for an answer to a question of ours: the try it was asked about. A notice does not say which one it means. */
  asked?: number;
}

/**
 * The end of a refund. The money is gone when the company says so, whichever try it was and whatever we thought of
 * it. A failure counts only for the try that is on its way: another one started too early would pay twice.
 */
export async function settleRefund(trx: Trx, id: string, news: RefundNews): Promise<void> {
  const row = await trx
    .selectFrom("refund")
    .innerJoin("payment", "payment.id", "refund.paymentId")
    .where("refund.id", "=", id)
    .where("refund.status", "!=", "completed")
    .select([
      "refund.id",
      "refund.status",
      "refund.paymentId",
      "refund.amountPaise",
      "refund.tries",
      "refund.providerReference",
      "refund.pastReferences",
      "payment.accountId",
    ])
    .forUpdate("refund")
    .executeTakeFirst();
  if (!row) return;
  if (news.done) {
    await trx
      .updateTable("refund")
      .set({
        status: "completed",
        completedAt: now,
        lastError: null,
        ...(news.reference && { providerReference: news.reference }),
      })
      .where("id", "=", id)
      .execute();
    await creditNote(trx, row);
    await notify(trx, row.accountId, "offers", "refund_done", `refund-done:${id}`, { paymentId: row.paymentId });
    return;
  }
  if (row.status === "failed" || (news.reference && row.pastReferences.includes(news.reference))) return;
  if (news.asked === undefined) {
    if (row.status !== "sent") return;
    if (row.providerReference !== news.reference) {
      // The company named no reference when it took this try, so it is asked how that one stands.
      if (!row.providerReference)
        await trx.updateTable("refund").set({ nextTryAt: now }).where("id", "=", id).execute();
      return;
    }
  } else if (news.asked !== row.tries) return;
  const tries = row.tries + 1;
  const again = !!company() && tries < TRIES;
  const past = news.reference ?? row.providerReference;
  await trx
    .updateTable("refund")
    .set({
      status: again ? "approved" : "failed",
      tries,
      lastError: news.reason ?? "refused",
      nextTryAt: sql<Date>`now() + make_interval(hours => ${2 ** tries}::int)`,
      providerReference: null,
      ...(past && { pastReferences: [...row.pastReferences, past] }),
    })
    .where("id", "=", id)
    .execute();
  if (!again) await tellAdmins(trx, "refund_stuck", `refund-stuck:${id}:${tries}`, { paymentId: row.paymentId });
}

const BATCH = 50;
/** After so many calls without a valid answer the admins hear of it. */
const SILENT = 5;

/** The same try is asked about later, so that a refund the company cannot answer does not stand before the others. */
const waitLonger = (db: Db, row: { id: string; paymentId: string }) =>
  db.transaction().execute(async (trx) => {
    const { noAnswer } = await trx
      .updateTable("refund")
      .set({
        noAnswer: sql`no_answer + 1`,
        nextTryAt: sql<Date>`now() + least(interval '5 minutes' * 2 ^ least(no_answer, 10), interval '1 day')`,
      })
      .where("id", "=", row.id)
      .returning("noAnswer")
      .executeTakeFirstOrThrow();
    if (noAnswer === SILENT) {
      await tellAdmins(trx, "refund_stuck", `refund-silent:${row.id}`, { paymentId: row.paymentId });
    }
  });

/** Sends what was approved, and asks about what was sent and not answered for a day. */
export async function sendRefunds(db: Db): Promise<void> {
  const by = company();
  if (!by) return;
  const rows = await db
    .selectFrom("refund")
    .innerJoin("payment", "payment.id", "refund.paymentId")
    .where("refund.status", "in", ["approved", "sent"])
    .where("refund.nextTryAt", "<=", now)
    .where((eb) => eb.or([eb("payment.supplier", "is", null), eb("payment.supplier", "=", by.name)]))
    .select([
      "refund.id",
      "refund.status",
      "refund.tries",
      "refund.amountPaise",
      "refund.paymentId",
      "payment.providerReference",
    ])
    .orderBy("refund.nextTryAt")
    .limit(BATCH)
    .execute();
  for (const row of rows) {
    const answer =
      row.status === "sent"
        ? await refundState(by, row.id)
        : await sendRefund(by, {
            ourId: row.id,
            key: `${row.id}-${row.tries}`,
            paymentReference: row.providerReference!,
            amountPaise: row.amountPaise,
          });
    if (!answer) {
      await waitLonger(db, row);
      continue;
    }
    await db.transaction().execute(async (trx) => {
      await trx.updateTable("refund").set({ noAnswer: 0 }).where("id", "=", row.id).execute();
      if (answer.state !== "sent") {
        await settleRefund(trx, row.id, {
          done: answer.state === "completed",
          reference: answer.reference,
          reason: answer.reason,
          asked: row.tries,
        });
        // An answer about an earlier try leaves this one waiting.
        await trx
          .updateTable("refund")
          .set({ nextTryAt: sql<Date>`now() + interval '1 day'` })
          .where("id", "=", row.id)
          .where("status", "=", "sent")
          .where("nextTryAt", "<=", now)
          .execute();
        return;
      }
      await trx
        .updateTable("refund")
        .set({
          status: "sent",
          nextTryAt: sql<Date>`now() + interval '1 day'`,
          ...(answer.reference && { providerReference: answer.reference }),
        })
        .where("id", "=", row.id)
        .where("tries", "=", row.tries)
        .where("status", "in", ["approved", "sent"])
        .execute();
    });
  }
}

/** Asks for one payment whose page was opened. False when there is no answer. */
export async function askPayment(db: Db, row: { id: string; orderReference: string | null }): Promise<boolean> {
  const by = company();
  if (!by || !row.orderReference) return false;
  const answer = await paymentState(by, row.orderReference);
  if (!answer) return false;
  if (answer.state !== "waiting") {
    await db.transaction().execute((trx) =>
      settlePayment(trx, row.id, {
        paid: answer.state === "paid",
        reference: answer.reference,
        amountPaise: answer.amountPaise,
        reason: answer.state === "failed" ? answer.reason : null,
      }),
    );
  }
  return true;
}

/** For payments whose message never arrived, also when one that failed was paid after all. Those not asked about longest come first, so each has its turn. */
export async function askPayments(db: Db): Promise<void> {
  if (!company()) return;
  const rows = await db
    .selectFrom("payment")
    .where("status", "in", ["pending", "failed"])
    .where("orderReference", "is not", null)
    .where(sql<boolean>`page_opened_at between now() - interval '3 days' and now() - interval '5 minutes'`)
    .select(["id", "orderReference"])
    .orderBy("askedAt", (order) => order.asc().nullsFirst())
    .orderBy("pageOpenedAt", "desc")
    .limit(BATCH)
    .execute();
  const failures: unknown[] = [];
  for (const row of rows) {
    await db.updateTable("payment").set({ askedAt: now }).where("id", "=", row.id).execute();
    await askPayment(db, row).catch((error) => failures.push(error));
  }
  if (failures.length) throw new AggregateError(failures, `${failures.length} payments could not be settled`);
}

/** Days that a worker which was away for long still catches up on. */
const CAUGHT_UP = 31;

/**
 * Lays the lists of the company beside ours, for every day since the last one that was compared, up to the day
 * before yesterday. The marker is that last day, so neither a late run nor one that drifts past midnight skips one.
 */
export async function comparePayments(db: Db): Promise<void> {
  const by = company();
  if (!by) return;
  const { rows: days } = await sql<{ day: string }>`
    with ends as (select (now() at time zone 'Asia/Kolkata')::date - 2 as last)
    select to_char(d, 'YYYY-MM-DD') as day from ends, generate_series(
      greatest(coalesce((select marker::date + 1 from system_run where name = 'payments-compared'), last), last - ${CAUGHT_UP - 1}::int),
      last, interval '1 day') d order by d`.execute(db);
  const kept = new Map<string, Entry[]>();
  const listOf = async (day: string) => {
    const list = kept.get(day) ?? (await dayList(by, day));
    if (!list) throw new Error("The payment company gave no list");
    kept.set(day, list);
    return list;
  };
  for (const { day } of days) {
    await compareDay(db, day, listOf);
    await sql`insert into system_run (name, marker) values ('payments-compared', ${day})
      on conflict (name) do update set marker = excluded.marker`.execute(db);
  }
}

/** Their day can end at another minute than ours, so the days beside it are read too. */
async function compareDay(db: Db, day: string, listOf: (day: string) => Promise<Entry[]>): Promise<void> {
  const lists: Entry[][] = [];
  for (const beside of [-1, 0, 1]) {
    lists.push(await listOf(new Date(Date.parse(day) + beside * 86_400_000).toISOString().slice(0, 10)));
  }
  const theirs = new Map(lists.flat().map((one) => [one.reference, one]));
  const { rows: ours } = await sql<{ reference: string; paise: number; state: string; today: boolean }>`
    with span as (select ${day}::date::timestamp at time zone 'Asia/Kolkata' as from_time,
      (${day}::date + 1)::timestamp at time zone 'Asia/Kolkata' as to_time)
    select provider_reference as reference, amount_paise::float8 as paise, status as state,
        coalesce(status = 'paid' and paid_at >= from_time and paid_at < to_time, false) as today
      from payment, span where provider_reference is not null
        and ((paid_at >= from_time and paid_at < to_time) or provider_reference = any(${lists[1]!.map((one) => one.reference)}::text[]))
    union all
    select provider_reference, amount_paise::float8, status,
        coalesce(status = 'completed' and completed_at >= from_time and completed_at < to_time, false)
      from refund, span where provider_reference is not null
        and ((completed_at >= from_time and completed_at < to_time) or provider_reference = any(${lists[1]!.map((one) => one.reference)}::text[]))`.execute(
    db,
  );
  const known = new Map(ours.map((one) => [one.reference, one]));
  const found: { reference: string; kind: string; oursPaise: number | null; theirsPaise: number | null }[] = [];
  for (const one of lists[1]!) {
    const here = known.get(one.reference);
    const both = { reference: one.reference, oursPaise: here?.paise ?? null, theirsPaise: one.amountPaise };
    // A payment that failed and that we never heard of moved no money.
    if (!here) {
      if (one.state !== "failed") found.push({ ...both, kind: "missing_here" });
    } else if (here.paise !== one.amountPaise) found.push({ ...both, kind: "other_amount" });
    else if (here.state !== one.state) found.push({ ...both, kind: "other_state" });
  }
  for (const one of ours) {
    if (one.today && !theirs.has(one.reference)) {
      found.push({ reference: one.reference, kind: "missing_there", oursPaise: one.paise, theirsPaise: null });
    }
  }
  if (!found.length) return;
  await db.transaction().execute(async (trx) => {
    const saved = await trx
      .insertInto("paymentDifference")
      .values(found.map((one) => ({ ...one, day })))
      .onConflict((conflict) => conflict.doNothing())
      .returning("id")
      .execute();
    if (saved.length) await tellAdmins(trx, "payment_difference", `payment-difference:${day}`);
  });
}

/** Adverts whose time is over stop, and what they did not use goes back. */
export async function endCampaigns(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string }>`
      update campaign set status = 'ended' where id in (select id from campaign
        where status in ('checking', 'running', 'paused') and (ends_at < now()
            or (status = 'running' and spent_paise + greatest(coalesce(view_paise, ${settings.adverts.viewPaise}::bigint), coalesce(click_paise, 0)) > budget_paise)) limit ${BATCH} for update skip locked)
      returning id`.execute(trx);
    for (const { id } of rows) await refundUnused(trx, id, "The advert ended before its budget was used");
  });
}

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { liveChecksNeeded } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { startCheckCall } from "../calls.ts";
import {
  checksOf,
  endCheckCalls,
  hasBegun,
  type Kind,
  mayJoin,
  openCall,
  shown,
  TABLE,
  waitingCheck,
} from "../live-checks.ts";
import { OPEN, ownOffer } from "./shared.ts";

/** The limits of a visit. */
const time = z.iso.datetime({ offset: true }).transform((value, ctx) => {
  const when = new Date(value);
  const ahead = when.getTime() - Date.now();
  if (ahead < 30 * 60_000 || ahead > 90 * 86_400_000) {
    ctx.addIssue({
      code: "custom",
      message: "Choose a time from 30 minutes to 90 days from now",
      params: { code: ahead < 30 * 60_000 ? "time_past" : "time_soon", values: { days: 90 } },
    });
    return z.NEVER;
  }
  return when;
});

const proposal = z
  .object({ times: z.array(time).min(1).max(3).optional(), at: time.optional() })
  .refine((value) => value.times || value.at, {
    path: ["times"],
    message: "Choose a time",
    params: { code: "needed" },
  });

async function landNeeds(trx: Trx, offerId: string) {
  const offer = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("offer.id", "=", offerId)
    .select(["type", "stateCode", "liveCheckAsked"])
    .executeTakeFirstOrThrow();
  const set = await rulesFor(trx, offer.stateCode);
  return { needs: liveChecksNeeded(offer, set?.rules.landChecks), asked: offer.liveCheckAsked };
}

const holds = (check: { result: string; expiresAt: Date | null }, days = 0) =>
  check.result === "passed" && (!check.expiresAt || check.expiresAt.getTime() > Date.now() + days * 86_400_000);

/** Whether the seller may offer times for this check now. */
async function mayBook(trx: Trx, offerId: string, kind: Kind, needs: Awaited<ReturnType<typeof landNeeds>>["needs"]) {
  if (!needs) return kind === "visit";
  const passed = await checksOf(trx, kind, "offerId", offerId);
  if (passed.some((check) => !check.cancelledAt && holds(check, settings.checkReminderDays))) return false;
  if (kind === "video" || needs === "visit" || needs === "either") return true;
  // Nobody travels for a listing that fails at once.
  const videos = await checksOf(trx, "video", "offerId", offerId);
  return videos.some((check) => !check.cancelledAt && holds(check));
}

export async function appointments(app: FastifyInstance) {
  const { db } = app;

  for (const [path, kind] of [
    ["live-video", "video"],
    ["site-visits", "visit"],
  ] as const) {
    const table = TABLE[kind];

    app.post(`/offers/:id/${path}`, async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const body = proposal.parse(request.body);
      const times = (body.times ?? [body.at!]).sort((a, b) => a.getTime() - b.getTime());
      const first = times[0]!;
      await limit(db, `visit:${signedIn(request).id}`, settings.visits.proposalsPerDay, 86_400);
      const saved = await change(request, async (trx, person) => {
        const offer = await ownOffer(trx, person, id);
        if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
        if (!(await mayBook(trx, id, kind, (await landNeeds(trx, id)).needs))) throw new AppError("WRONG_STEP");
        // Until one is accepted, the earliest time is what staff sort and see.
        const set = { proposedTimes: times, scheduledAt: first, acceptedAt: null };
        const answer = (checkId: string) => ({ id: checkId, at: first.toISOString(), times });
        const waiting = await waitingCheck(trx, kind, id);
        if (!waiting) {
          const row = await trx
            .insertInto(table)
            .values({ offerId: id, ...set })
            .returning("id")
            .executeTakeFirstOrThrow();
          return answer(row.id);
        }
        if (await hasBegun(trx, kind, waiting)) throw new AppError("VISIT_STARTED");
        if (kind === "video" && waiting.staffId) await endCheckCalls(trx, offer.sellerId, person.id, waiting.id);
        await trx.updateTable(table).set(set).where("id", "=", waiting.id).execute();
        if (waiting.acceptedAt && waiting.staffId) {
          const template = kind === "video" ? "video_times" : "visit_proposed";
          await notify(trx, waiting.staffId, "visits", template, `${path}:${waiting.id}:moved:${Date.now()}`, {
            offerId: id,
          });
        }
        return answer(waiting.id);
      });
      return reply.status(201).send(saved);
    });

    app.post(`/offers/:id/${path}/cancel`, { config: { who: "restricted" } }, async (request, reply) => {
      const { id } = idParam.parse(request.params);
      await change(request, async (trx, person) => {
        const offer = await ownOffer(trx, person, id);
        const waiting = await waitingCheck(trx, kind, id);
        if (!waiting) throw new AppError("WRONG_STEP");
        if (await hasBegun(trx, kind, waiting)) throw new AppError("VISIT_STARTED");
        if (kind === "video" && waiting.staffId) await endCheckCalls(trx, offer.sellerId, person.id, waiting.id);
        await trx
          .updateTable(table)
          .set({ cancelledAt: new Date(), cancelledBy: person.id })
          .where("id", "=", waiting.id)
          .execute();
        if (waiting.acceptedAt && waiting.staffId) {
          await notify(trx, waiting.staffId, "visits", "visit_cancelled", `${path}:${waiting.id}:cancelled`, {
            offerId: id,
          });
        }
      });
      return reply.status(204).send();
    });
  }

  /** The seller opens the call from the notice. A call that already rings is given back, to be answered. */
  app.post("/offers/:id/live-video/call", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await limit(db, `call:${signedIn(request).id}`, 30, 3600);
    const saved = await change(request, async (trx, person) => {
      // Staff meet the seller they checked, not a colleague.
      if ((await ownOffer(trx, person, id)).sellerId !== person.id) throw new AppError("NOT_ALLOWED");
      const waiting = await waitingCheck(trx, "video", id);
      if (!waiting || !mayJoin(waiting)) throw new AppError("WRONG_STEP");
      return (
        (await openCall(trx, waiting.id)) ?? {
          ...(await startCheckCall(trx, person, waiting.id)),
          startedBy: person.id,
        }
      );
    });
    return reply.status(201).send(saved);
  });

  app.get("/offers/:id/live-checks", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const offer = await ownOffer(trx, person, id);
      const { needs, asked } = await landNeeds(trx, id);
      const open = (OPEN as readonly string[]).includes(offer.status);
      const items = [];
      for (const kind of ["video", "visit"] as const) {
        for (const check of await checksOf(trx, kind, "offerId", id)) {
          const call = kind === "video" ? await openCall(trx, check.id) : undefined;
          items.push({ ...shown(kind, check), callId: call?.id ?? null });
        }
      }
      return {
        needs,
        /** What the reviewer wants to see. */
        asked: needs && asked,
        mayBook: {
          video: open && (await mayBook(trx, id, "video", needs)),
          visit: open && (await mayBook(trx, id, "visit", needs)),
        },
        items,
      };
    });
  });
}

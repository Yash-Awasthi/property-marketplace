import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { rulesFor, stateRules } from "../../state-rules.ts";
import { reason } from "./shared.ts";

const version = z.object({
  stateCode: z.string().regex(/^[A-Z]{2}$/),
  openToPublic: z.boolean(),
  rules: stateRules,
  sources: z
    .array(
      z.object({
        title: z.string().min(3),
        url: z.url(),
        checkedOn: z.iso.date(),
        note: z.string().max(1000).optional(),
      }),
    )
    .min(1),
  reviewedBy: z.string().trim().min(3).max(200),
  effectiveFrom: z.iso.date(),
});
type Version = z.output<typeof version>;

const latest = (trx: Trx, stateCode: string) =>
  trx
    .selectFrom("stateRuleSet")
    .where("stateCode", "=", stateCode)
    .orderBy("version", "desc")
    .select(["version", "openToPublic"])
    .executeTakeFirst();

/** A state without a place in it could be listed in by nobody. */
async function needPlaces(trx: Trx, stateCode: string) {
  const found = await trx
    .selectFrom("locality")
    .where("stateCode", "=", stateCode)
    .where("kind", "in", ["city", "locality"])
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (!found) throw new AppError("PLACES_NEEDED");
}

async function addVersion(trx: Trx, body: Version, proposedBy: string, approvedBy: string | null) {
  const last = await latest(trx, body.stateCode);
  return trx
    .insertInto("stateRuleSet")
    .values({
      stateCode: body.stateCode,
      version: (last?.version ?? 0) + 1,
      openToPublic: body.openToPublic,
      rules: JSON.stringify(body.rules),
      sources: JSON.stringify(body.sources),
      reviewedBy: body.reviewedBy,
      effectiveFrom: body.effectiveFrom,
      proposedBy,
      approvedBy,
      approvedAt: approvedBy ? now : null,
    })
    .returning(["id", "version"])
    .executeTakeFirstOrThrow();
}

export function stateRuleSets(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/state-rules", async (request) => {
    staff(request, "admin");
    const items = await db
      .selectFrom("stateRuleSet")
      .selectAll()
      .orderBy("stateCode")
      .orderBy("version", "desc")
      .execute();
    const proposals = await db
      .selectFrom("stateRuleProposal")
      .where("decision", "is", null)
      .selectAll()
      .orderBy("createdAt")
      .execute();
    const interest = await asSystem(() =>
      db
        .selectFrom("stateInterest")
        .groupBy("stateCode")
        .select(["stateCode", sql<number>`count(*)::int`.as("people")])
        .execute(),
    );
    return { items, proposals, waiting: Object.fromEntries(interest.map((row) => [row.stateCode, row.people])) };
  });

  app.post("/staff/state-rules", async (request, reply) => {
    staff(request, "admin");
    const body = version.extend({ reason, baseVersion: z.int().min(0).optional() }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      await lock(trx, `state-rules:${body.stateCode}`);
      const last = await latest(trx, body.stateCode);
      if (body.baseVersion !== undefined && body.baseVersion !== (last?.version ?? 0)) throw new AppError("CHANGED");
      const waiting = await trx
        .selectFrom("stateRuleProposal")
        .where("stateCode", "=", body.stateCode)
        .where("decision", "is", null)
        .select("id")
        .executeTakeFirst();
      if (waiting) throw new AppError("CHANGED");
      const open = last?.openToPublic || (await rulesFor(trx, body.stateCode))?.openToPublic;
      const details = { state: body.stateCode, open: body.openToPublic };
      if (!body.openToPublic && !open) {
        const row = await addVersion(trx, body, person.id, null);
        await audit(trx, person.id, "state_rules.add", { type: "state_rules", id: row.id }, body.reason, {
          ...details,
          version: row.version,
        });
        return row;
      }
      if (body.openToPublic) await needPlaces(trx, body.stateCode);
      const { id: proposalId } = await trx
        .insertInto("stateRuleProposal")
        .values({
          stateCode: body.stateCode,
          openToPublic: body.openToPublic,
          rules: JSON.stringify(body.rules),
          sources: JSON.stringify(body.sources),
          reviewedBy: body.reviewedBy,
          effectiveFrom: body.effectiveFrom,
          reason: body.reason,
          requestedBy: person.id,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "state_rules.propose", { type: "state_rules", id: proposalId }, body.reason, details);
      return { proposalId };
    });
    return reply.status("proposalId" in saved ? 202 : 201).send(saved);
  });

  /** Another administrator decides. The one who asked may only take it back. */
  app.post("/staff/state-rules/proposals/:id", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z.object({ decision: z.enum(["approved", "refused"]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const proposal = await trx
        .selectFrom("stateRuleProposal")
        .where("id", "=", id)
        .where("decision", "is", null)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!proposal) throw new AppError("WRONG_STEP");
      const approved = body.decision === "approved";
      if (approved && proposal.requestedBy === person.id) throw new AppError("SECOND_PERSON");
      await trx
        .updateTable("stateRuleProposal")
        .set({ decision: body.decision, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, `state_rules.${body.decision}`, { type: "state_rules", id }, body.reason, {
        state: proposal.stateCode,
        requestedBy: proposal.requestedBy,
      });
      if (!approved) return { decision: body.decision };
      await lock(trx, `state-rules:${proposal.stateCode}`);
      if (proposal.openToPublic) await needPlaces(trx, proposal.stateCode);
      const row = await addVersion(
        trx,
        { ...proposal, rules: stateRules.parse(proposal.rules), sources: proposal.sources as Version["sources"] },
        proposal.requestedBy,
        person.id,
      );
      return { decision: body.decision, ...row };
    });
  });
}

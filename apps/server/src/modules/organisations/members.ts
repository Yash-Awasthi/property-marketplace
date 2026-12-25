import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";
import { leave } from "./hand-over.ts";
import { membersOf, needLeader, placeOf, rights } from "./shared.ts";

export function members(app: FastifyInstance) {
  app.patch("/office/members/:id", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = rights
      .partial()
      .extend({ role: z.enum(["owner", "manager", "member"]).optional() })
      .parse(request.body);
    await change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      needLeader(place);
      await asSystem(async () => {
        const all = await membersOf(trx, place.id).execute();
        const member = all.find((row) => row.id === id);
        if (!member) throw new AppError("NOT_FOUND");
        // A manager decides about plain members, and makes nobody more than that.
        if (place.role !== "owner" && (member.role !== "member" || (body.role && body.role !== "member"))) {
          throw new AppError("OFFICE_RIGHT");
        }
        const owners = all.filter((row) => row.role === "owner");
        if (member.role === "owner" && body.role && body.role !== "owner" && owners.length === 1) {
          throw new AppError("LAST_OWNER");
        }
        if (!Object.keys(body).length) return;
        await trx
          .updateTable("organisationMember")
          .set(body)
          .where("organisationId", "=", place.id)
          .where("accountId", "=", id)
          .execute();
        await audit(trx, person.id, "office.rights", { type: "organisation", id: place.id }, null, {
          person: id,
          ...body,
        });
      });
    });
    return reply.status(204).send();
  });

  /** A leader ends the work of a colleague, or anybody their own. */
  app.delete("/office/members/:id", { config: { who: "restricted" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { to } = z.object({ to: z.uuid().optional() }).parse(request.query);
    await change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      if (id !== person.id) {
        needLeader(place);
        const member = await asSystem(() =>
          membersOf(trx, place.id).where("organisationMember.accountId", "=", id).executeTakeFirst(),
        );
        if (!member) throw new AppError("NOT_FOUND");
        if (place.role !== "owner" && member.role !== "member") throw new AppError("OFFICE_RIGHT");
      }
      await leave(trx, place, id, { to, by: person.id });
    });
    return reply.status(204).send();
  });
}

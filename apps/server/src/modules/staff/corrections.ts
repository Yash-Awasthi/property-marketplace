import type { FastifyInstance } from "fastify";
import { audit } from "../../audit.ts";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { type Point, polygonText } from "../../geo.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { refuseOwnCase, verdict } from "./shared.ts";

export function corrections(app: FastifyInstance) {
  app.post("/staff/corrections/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("propertyCorrection")
        .where("id", "=", id)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.requestedBy, row.propertyId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      if (body.result === "passed") {
        const { boundary, details, ...plainFields } = row.proposed as { boundary?: Point[]; details?: object } & Record<
          string,
          never
        >;
        await trx
          .updateTable("property")
          .set((eb) => ({
            ...plainFields,
            ...(boundary && {
              boundary: polygonText(boundary),
              boundaryGeojson: JSON.stringify({ type: "Polygon", coordinates: [[...boundary, boundary[0]]] }),
            }),
            ...(details && { details: sql`details || ${JSON.stringify(details)}::jsonb` }),
            updatedAt: now,
            version: eb("version", "+", 1),
          }))
          .where("id", "=", row.propertyId)
          .execute();
      }
      await trx
        .updateTable("propertyCorrection")
        .set({ result: body.result, note: body.reason, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, `correction.${body.result}`, { type: "property", id: row.propertyId }, body.reason);
      await notify(trx, row.requestedBy, "offers", `correction_${body.result}`, `correction:${id}`, {
        propertyId: row.propertyId,
        reason: body.reason,
      });
      return { result: body.result };
    });
  });
}

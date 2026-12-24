import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { change, staff } from "../../http.ts";
import { askSecondPerson, reason } from "./shared.ts";

export function roles(app: FastifyInstance) {
  app.post("/staff/roles", async (request) => {
    staff(request, "admin");
    const body = z
      .object({ accountId: z.uuid(), role: z.enum(["reviewer", "support", "admin"]), reason })
      .parse(request.body);
    return change(request, (trx, person) =>
      askSecondPerson(trx, person, `role.grant.${body.role}`, "account", body.accountId, body.reason),
    );
  });
}

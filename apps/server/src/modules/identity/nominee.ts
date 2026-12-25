import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { encrypt } from "../../crypto.ts";
import { asAccount, now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, requireFresh, signedIn } from "../../http.ts";
import { checkName } from "./profile.ts";
import { contact, ownContact, readNominee } from "./shared.ts";

export function nominee(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/nominee", async (request) => ({ nominee: await asAccount(db, signedIn(request).id, readNominee) }));

  /** The person who may use these rights after death or loss of capacity. */
  app.put("/me/nominee", async (request) => {
    requireFresh(request);
    const body = z
      .strictObject({ name: z.string().trim().min(1).max(80), relation: z.string().trim().min(1).max(60), contact })
      .parse(request.body);
    checkName("name", body.name);
    await change(request, async (trx, person) => {
      const own = await ownContact(trx);
      if ([own.phone, own.email].includes(body.contact.value)) {
        throw new AppError("BAD_REQUEST", {
          fields: { contact: "Enter the other person's number or email" },
          problems: { contact: { code: "contact_other" } },
        });
      }
      const row = { name: body.name, relation: body.relation, contactEncrypted: encrypt(body.contact.value) };
      await trx
        .insertInto("nominee")
        .values({ accountId: person.id, ...row })
        .onConflict((conflict) => conflict.column("accountId").doUpdateSet({ ...row, updatedAt: now }))
        .execute();
    });
    // Not from `change`, which keeps its answer for a repeated request, and would keep the contact in clear with it.
    return { name: body.name, relation: body.relation, contact: body.contact.value };
  });

  app.delete("/me/nominee", async (request, reply) => {
    requireFresh(request);
    await change(request, (trx, person) => trx.deleteFrom("nominee").where("accountId", "=", person.id).execute());
    return reply.status(204).send();
  });
}

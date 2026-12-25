import type { FastifyInstance } from "fastify";
import { AppError } from "../errors.ts";
import { switches } from "../settings.ts";
import { invites } from "./organisations/invites.ts";
import { members } from "./organisations/members.ts";
import { office } from "./organisations/office.ts";

export { leaveAnyOffice } from "./organisations/hand-over.ts";

/** Offices of brokers and builders, who works there and what each person may do. */
export async function organisations(app: FastifyInstance) {
  app.addHook("onRequest", async () => {
    if (!switches.organisations) throw new AppError("SWITCHED_OFF");
  });
  office(app);
  members(app);
  invites(app);
}

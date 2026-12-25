import type { FastifyInstance } from "fastify";
import { invites } from "./organisations/invites.ts";
import { members } from "./organisations/members.ts";
import { office } from "./organisations/office.ts";

export { leaveAnyOffice } from "./organisations/hand-over.ts";
export { inviteText } from "./organisations/invites.ts";

/** Offices of brokers and builders, who works there and what each person may do. */
export async function organisations(app: FastifyInstance) {
  office(app);
  members(app);
  invites(app);
}

import type { FastifyInstance } from "fastify";
import { routes } from "./leads/routes.ts";

export { countAnswers, remindLeads } from "./leads/clock.ts";
export { answerTime, countSave, countVisit, moveLead } from "./leads/track.ts";

/** Who asked, who waits, and what works, for the seller's side only. */
export async function leads(app: FastifyInstance) {
  routes(app);
}

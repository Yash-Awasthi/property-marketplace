import type { FastifyInstance } from "fastify";
import { appeals } from "./trust/appeals.ts";
import { complaints } from "./trust/complaints.ts";

export { CATEGORIES } from "./trust/complaints.ts";

export async function trust(app: FastifyInstance) {
  complaints(app);
  appeals(app);
}

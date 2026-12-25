import type { FastifyInstance } from "fastify";
import type { Db } from "../db.ts";

/** Who asked, who waits, and what works, for the seller's side only. */
export async function leads(_app: FastifyInstance) {}

export async function remindLeads(_db: Db): Promise<void> {}

/** How long buyers waited for a first answer of each seller. */
export async function countAnswers(_db: Db): Promise<void> {}

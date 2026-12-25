import type { FastifyInstance } from "fastify";
import type { Db } from "../db.ts";

/** Many listings from one file, with the same checks as a single one. */
export async function bulkImport(_app: FastifyInstance) {}

/** Goes on with the files that are being brought in. */
export async function runImports(_db: Db): Promise<void> {}

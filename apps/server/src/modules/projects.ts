import type { FastifyInstance } from "fastify";
import { editProject } from "./projects/edit.ts";
import { publicProject } from "./projects/public.ts";

/** Whole projects of a builder: unit types, building progress and registrations. */
export async function projects(app: FastifyInstance) {
  publicProject(app);
  editProject(app);
}

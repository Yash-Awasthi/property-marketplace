import type { FastifyInstance } from "fastify";
import { AppError } from "../errors.ts";
import { switches } from "../settings.ts";
import { editProject } from "./projects/edit.ts";
import { publicProject } from "./projects/public.ts";

/** Whole projects of a builder: unit types, building progress and registrations. */
export async function projects(app: FastifyInstance) {
  app.addHook("onRequest", async () => {
    if (!switches.projects) throw new AppError("SWITCHED_OFF");
  });
  publicProject(app);
  editProject(app);
}

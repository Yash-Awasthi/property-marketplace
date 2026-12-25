import type { FastifyInstance } from "fastify";
import { AppError } from "../errors.ts";
import { switches } from "../settings.ts";
import { addresses } from "./partners/addresses.ts";
import { interfaceRoutes } from "./partners/interface.ts";
import { keys } from "./partners/keys.ts";
import { signInRoutes } from "./partners/sign-in.ts";

/** Keys, listings and events for the own programs of an office. */
export async function partners(app: FastifyInstance) {
  app.addHook("onRequest", async () => {
    if (!switches.partners || !switches.organisations) throw new AppError("SWITCHED_OFF");
  });
  keys(app);
  addresses(app);
  interfaceRoutes(app);
  signInRoutes(app);
}

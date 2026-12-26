import type { FastifyInstance } from "fastify";
import { appointments } from "./offers/appointments.ts";
import { authority } from "./offers/authority.ts";
import { create } from "./offers/create.ts";
import { lifecycle } from "./offers/lifecycle.ts";
import { list } from "./offers/list.ts";
import { papers } from "./offers/papers.ts";

export { checkedOwner, ownerText } from "./offers/authority.ts";
export { closeOffer, confirmAvailability, submitOffer, updateTerms } from "./offers/lifecycle.ts";
export { changeProperty, propertyChange } from "./offers/property.ts";
export { agreed, forOffice, INTENTS, type Listing, SELLER_ROLES, saveOffer } from "./offers/save.ts";
export { belongs, checkVersion, OPEN, ownOffer, terms } from "./offers/shared.ts";

export async function offers(app: FastifyInstance) {
  await create(app);
  await list(app);
  await lifecycle(app);
  await authority(app);
  await papers(app);
  await appointments(app);
}

import type { FastifyInstance } from "fastify";
import { appointments } from "./offers/appointments.ts";
import { authority } from "./offers/authority.ts";
import { captures } from "./offers/captures.ts";
import { claims } from "./offers/claims.ts";
import { create } from "./offers/create.ts";
import { deals, provenByPaper, unproveByPaper } from "./offers/deals.ts";
import { group } from "./offers/group.ts";
import { lifecycle } from "./offers/lifecycle.ts";
import { list } from "./offers/list.ts";
import { papers } from "./offers/papers.ts";
import { roomRoutes } from "./offers/rooms.ts";

export { ownerText, rangeFor } from "./offers/authority.ts";
export { captureCases, captureOf } from "./offers/captures.ts";
export { checkedOwner } from "./offers/claims.ts";
export { closeOffer, confirmAvailability, submitOffer, updateTerms } from "./offers/lifecycle.ts";
export { changeProperty, propertyChange } from "./offers/property.ts";
export { agreed, forOffice, INTENTS, type Listing, SELLER_ROLES, saveOffer } from "./offers/save.ts";
export { belongs, brokerageOf, checkVersion, OPEN, ownershipOf, ownOffer, terms } from "./offers/shared.ts";
export { provenByPaper, unproveByPaper };

export async function offers(app: FastifyInstance) {
  await create(app);
  await list(app);
  await lifecycle(app);
  await authority(app);
  group(app);
  await claims(app);
  await deals(app);
  await papers(app);
  roomRoutes(app);
  captures(app);
  await appointments(app);
}

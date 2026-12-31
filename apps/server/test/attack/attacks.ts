import { randomUUID } from "node:crypto";
import { settings } from "../../src/settings.ts";
import type { Test } from "../help.ts";
import { type maker, picture } from "../make.ts";
import type { Headers, World } from "./world.ts";

export interface Attack {
  path: string;
  body?: unknown;
  headers?: Headers;
  /** Whose record it is, if not the seller's. */
  by?: "buyer" | "colleague";
  /** What the stranger is told, if not that nothing is there. */
  stranger?: string | { status: number; body: unknown };
  /** What the owner is told, where the request reaches the record and does not fit its step. */
  owner?: string;
}
type Make = (papers: World["mine"]["seller"]) => Attack | Promise<Attack>;

const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const WHY = "It is not as the listing says";
const BYTES = Buffer.alloc(40, "%PDF-1.4 ");
const BEGIN = { "upload-offset": "0" };
/** Also the answer to a stranger where one statement asks for the owner and the step together. */
const STEP = "WRONG_STEP";

/** One request for each that names a record of somebody, as its owner would send it. */
// In this order, because some requests end what the ones before them need.
export const attacksOn = (t: Test, make: ReturnType<typeof maker>, w: World): Record<string, Make> => ({
  "GET /imports/{id}": () => ({ path: `/imports/${w.brought}` }),
  "POST /imports/{id}/archive": () => ({ path: `/imports/${w.brought}/archive`, body: { bytes: 40 }, stranger: STEP }),
  "GET /uploads/import/{id}": () => ({ path: `/uploads/import/${w.brought}` }),
  "PATCH /uploads/import/{id}": () => ({ path: `/uploads/import/${w.brought}`, body: BYTES, headers: BEGIN }),
  "POST /uploads/import/{id}/complete": () => ({
    path: `/uploads/import/${w.brought}/complete`,
    // It is no archive.
    owner: "BAD_REQUEST",
  }),
  "POST /imports/{id}/start": () => ({
    path: `/imports/${w.brought}/start`,
    body: { publicPlace: settings.publicPlaceText },
  }),
  "POST /imports/{id}/rows/{line}/match": () => ({
    path: `/imports/${w.brought}/rows/2/match`,
    body: { answer: "different" },
    owner: STEP,
  }),
  "POST /imports/{id}/paper": ({ title }) => ({
    path: `/imports/${w.brought}/paper`,
    body: { kind: "title", documentId: title },
    stranger: STEP,
    owner: STEP,
  }),
  "POST /imports/{id}/submit": () => ({
    path: `/imports/${w.brought}/submit`,
    body: {},
    stranger: { status: 200, body: { sent: 0, lacking: [], more: false } },
  }),
  "POST /imports/{id}/undo": () => ({ path: `/imports/${w.brought}/undo` }),

  "GET /me/care/{number}": () => ({ path: `/me/care/${w.care}`, by: "buyer" }),
  "POST /me/care/{number}/messages": () => ({
    path: `/me/care/${w.care}/messages`,
    body: { body: "One more thing" },
    by: "buyer",
  }),
  "POST /me/care/{number}/close": () => ({ path: `/me/care/${w.care}/close`, by: "buyer" }),

  "POST /payments/{id}/page": () => ({
    path: `/payments/${w.payment}/page`,
    body: { name: "Asha Homes", stateCode: "CG" },
  }),
  "POST /payments/{id}/refresh": () => ({ path: `/payments/${w.payment}/refresh` }),
  "GET /me/invoices/{id}/document": () => ({ path: `/me/invoices/${w.payment}/document` }),
  "PUT /me/places/{id}/listing": () => ({
    path: `/me/places/${w.place}/listing`,
    body: { offerId: w.project.offerId },
  }),
  "DELETE /me/places/{id}": () => ({ path: `/me/places/${w.place}` }),
  "PUT /me/business/adverts/{id}/picture": async () => ({
    path: `/me/business/adverts/${w.advert}/picture`,
    body: await picture(),
    stranger: STEP,
  }),
  "PUT /me/business/adverts/{id}/video": () => ({
    path: `/me/business/adverts/${w.advert}/video`,
    body: Buffer.from("a video"),
    stranger: STEP,
  }),
  "POST /me/business/adverts/{id}/send": () => ({
    path: `/me/business/adverts/${w.advert}/send`,
    stranger: STEP,
    owner: STEP,
  }),
  "PATCH /campaigns/{id}": () => ({ path: `/campaigns/${w.advert}`, body: { status: "ended" }, stranger: STEP }),

  "GET /conversations/{id}": () => ({ path: `/conversations/${w.chat}` }),
  "GET /conversations/{id}/messages": () => ({ path: `/conversations/${w.chat}/messages` }),
  "GET /conversations/{id}/held": () => ({ path: `/conversations/${w.chat}/held` }),
  "POST /conversations/{id}/messages": () => ({
    path: `/conversations/${w.chat}/messages`,
    body: { id: randomUUID(), body: "It is me" },
  }),
  "PUT /conversations/{id}/read": () => ({ path: `/conversations/${w.chat}/read`, body: { sequence: 1 } }),
  "PUT /conversations/{id}/call-permission": () => ({
    path: `/conversations/${w.chat}/call-permission`,
    body: { allow: true },
  }),
  "POST /me/held-messages/{id}/review": () => ({
    path: `/me/held-messages/${w.held}/review`,
    by: "buyer",
    stranger: STEP,
  }),
  "GET /calls/{id}": () => ({ path: `/calls/${w.call}` }),
  "POST /calls/{id}/{action}": () => ({ path: `/calls/${w.call}/answer` }),
  "PUT /calls/{id}/recording-consent": () => ({ path: `/calls/${w.call}/recording-consent`, body: { agree: true } }),
  "POST /conversations/{id}/calls": () => ({
    path: `/conversations/${w.chat}/calls`,
    body: { medium: "browser_voice" },
    // They talk already.
    owner: STEP,
  }),
  "POST /conversations/{id}/phone-calls": () => ({ path: `/conversations/${w.chat}/phone-calls`, owner: STEP }),
  "POST /visits/{id}/{action}": () => ({ path: `/visits/${w.visit}/confirm` }),
  "POST /visits/{id}/share": () => ({ path: `/visits/${w.visit}/share`, by: "buyer" }),
  "POST /conversations/{id}/visits": () => ({
    path: `/conversations/${w.chat}/visits`,
    body: { startsAt: soon(75) },
    by: "buyer",
    owner: STEP,
  }),
  "POST /visits/{id}/review": () => ({
    path: `/visits/${w.met}/review`,
    body: { rating: 4, body: "All as it was shown" },
    by: "buyer",
  }),
  "POST /reviews/{id}/reply": () => ({
    path: `/reviews/${w.review}/reply`,
    body: { reply: "Thank you for the visit" },
    stranger: STEP,
  }),

  "GET /me/results/{id}": () => ({ path: `/me/results/${w.live.offerId}` }),
  "GET /leads/{id}/notes": () => ({ path: `/leads/${w.chat}/notes` }),
  "POST /leads/{id}/notes": () => ({ path: `/leads/${w.chat}/notes`, body: { body: "Call on Sunday" } }),
  "PUT /leads/{id}/state": () => ({ path: `/leads/${w.chat}/state`, body: { state: "visit" } }),
  "DELETE /leads/{id}/state": () => ({ path: `/leads/${w.chat}/state` }),
  "POST /leads/notes/{id}/done": () => ({ path: `/leads/notes/${w.note}/done` }),
  "DELETE /leads/notes/{id}": () => ({ path: `/leads/notes/${w.note}` }),

  "GET /documents/{id}/link": () => ({ path: `/documents/${w.paper}/link` }),
  "GET /uploads/{table}/{id}": () => ({ path: `/uploads/document/${w.open}` }),
  "PATCH /uploads/{table}/{id}": () => ({ path: `/uploads/document/${w.open}`, body: BYTES, headers: BEGIN }),
  "POST /uploads/{table}/{id}/complete": () => ({ path: `/uploads/document/${w.open}/complete` }),
  "PATCH /media/{id}": () => ({ path: `/media/${w.photo}`, body: { label: "Kitchen" } }),
  "PUT /offers/{id}/media/order": async () => ({
    path: `/offers/${w.live.offerId}/media/order`,
    body: {
      ids: (await t.owner.query("select id from media where offer_id = $1", [w.live.offerId])).rows.map(({ id }) => id),
    },
  }),
  "POST /offers/{id}/media": () => ({ path: `/offers/${w.live.offerId}/media`, body: { kind: "photo", bytes: 100 } }),

  "GET /offers/{id}": () => ({ path: `/offers/${w.draft}` }),
  "GET /offers/{id}/preview": () => ({ path: `/offers/${w.draft}/preview` }),
  "GET /offers/{id}/buyers": () => ({ path: `/offers/${w.live.offerId}/buyers` }),
  "GET /offers/{id}/live-checks": () => ({ path: `/offers/${w.live.offerId}/live-checks` }),
  "GET /offers/{id}/capture": () => ({ path: `/offers/${w.live.offerId}/capture` }),
  "PATCH /offers/{id}": async () => ({
    path: `/offers/${w.live.offerId}`,
    body: { description: "Now with a garden." },
    headers: await make.version(w.live.offerId),
  }),
  "PATCH /offers/{id}/property": async () => ({
    path: `/offers/${w.draft}/property`,
    body: { bedrooms: 4 },
    headers: await make.version(w.draft),
  }),
  "PUT /offers/{id}/rooms": async () => ({
    path: `/offers/${w.live.offerId}/rooms`,
    body: { rooms: [{ sharing: 2, pricePaise: 6_000_00, depositPaise: 0, freeBeds: 1 }] },
    headers: await make.version(w.live.offerId),
    owner: STEP,
  }),
  "POST /offers/{id}/authority": ({ title }) => ({
    path: `/offers/${w.draft}/authority`,
    body: { kind: "title", documentId: title },
  }),
  "POST /offers/{id}/papers": async ({ checklist }) => ({
    path: `/offers/${w.live.offerId}/papers`,
    body: {
      kind: (await w.seller.get(`/offers/${w.live.offerId}`)).body.checklist[0].kind,
      documentId: checklist,
    },
  }),
  "POST /offers/{id}/capture": () => ({ path: `/offers/${w.live.offerId}/capture` }),
  "POST /offers/{id}/capture/answer": () => ({
    path: `/offers/${w.live.offerId}/capture/answer`,
    body: { mine: true },
    owner: STEP,
  }),
  "POST /offers/{id}/confirm-availability": () => ({ path: `/offers/${w.live.offerId}/confirm-availability` }),
  "POST /offers/{id}/site-visits": () => ({ path: `/offers/${w.draft}/site-visits`, body: { at: soon(30) } }),
  "POST /offers/{id}/site-visits/cancel": () => ({ path: `/offers/${w.draft}/site-visits/cancel` }),
  "POST /offers/{id}/live-video": () => ({
    path: `/offers/${w.draft}/live-video`,
    body: { at: soon(30) },
    owner: STEP,
  }),
  "POST /offers/{id}/live-video/call": () => ({ path: `/offers/${w.draft}/live-video/call`, owner: STEP }),
  "POST /offers/{id}/live-video/cancel": () => ({ path: `/offers/${w.draft}/live-video/cancel`, owner: STEP }),
  "POST /offers/{id}/public-place": () => ({
    path: `/offers/${w.draft}/public-place`,
    body: { publicPlace: settings.publicPlaceText },
  }),
  "POST /offers/{id}/list": () => ({ path: `/offers/${w.draft}/list`, owner: STEP }),
  "POST /offers/{id}/submit": () => ({ path: `/offers/${w.draft}/submit`, owner: "INCOMPLETE" }),
  "POST /offers/{id}/appeal": () => ({
    path: `/offers/${w.live.offerId}/appeal`,
    body: { reason: WHY },
    owner: STEP,
  }),
  "GET /properties/{id}/other-offers": () => ({
    path: `/properties/${w.live.propertyId}/other-offers`,
    stranger: { status: 200, body: { proven: false, items: [] } },
  }),
  "DELETE /properties/{id}/broker-consents/{offerId}": () => ({
    path: `/properties/${w.live.propertyId}/broker-consents/${w.theirs[0]}`,
  }),
  "POST /properties/{id}/other-offers/{offerId}/take-down": () => ({
    path: `/properties/${w.live.propertyId}/other-offers/${w.theirs[1]}/take-down`,
  }),
  "POST /me/consent-requests/{id}": () => ({
    path: `/me/consent-requests/${w.consent}`,
    body: { allow: true, lowestPaise: 40_00_000_00, highestPaise: 50_00_000_00 },
  }),
  "POST /me/consent-requests/{id}/title": ({ title }) => ({
    path: `/me/consent-requests/${w.consent}/title`,
    body: { documentId: title },
  }),
  "POST /me/consent-requests/{id}/price": async () => {
    await t.owner.query("update authority set asked_price_paise = 390000000 where id = $1", [w.consent]);
    return { path: `/me/consent-requests/${w.consent}/price`, body: { allow: true, pricePaise: 39_00_000_00 } };
  },
  "POST /decisions/{id}/appeal": () => ({ path: `/decisions/${w.decided}/appeal`, body: { reason: WHY } }),

  "GET /offers/{id}/project": () => ({ path: `/offers/${w.project.offerId}/project` }),
  "POST /offers/{id}/project/{list}": async () => ({
    path: `/offers/${w.project.offerId}/project/unit-types`,
    body: { name: "Type B", bedrooms: 3, carpetSqft: 900 },
    headers: await make.version(w.project.offerId),
  }),
  "PUT /offers/{id}/project/{list}/{item}": async () => ({
    path: `/offers/${w.project.offerId}/project/unit-types/${w.unit}`,
    body: { name: "Type A", bedrooms: 2, carpetSqft: 700 },
    headers: await make.version(w.project.offerId),
  }),
  "DELETE /offers/{id}/project/{list}/{item}": async () => ({
    path: `/offers/${w.project.offerId}/project/unit-types/${w.unit}`,
    headers: await make.version(w.project.offerId),
  }),

  "PATCH /me/searches/{id}": () => ({ path: `/me/searches/${w.search}`, body: { name: "Seen" }, by: "buyer" }),
  "DELETE /me/searches/{id}": () => ({
    path: `/me/searches/${w.search}`,
    by: "buyer",
    stranger: { status: 204, body: Buffer.alloc(0) },
  }),
  "GET /complaints/{number}": () => ({ path: `/complaints/${w.complaint}`, by: "buyer" }),
  "POST /complaints/{number}/additions": () => ({
    path: `/complaints/${w.complaint}/additions`,
    body: { body: "One more detail" },
    by: "buyer",
  }),
  "POST /complaints/{number}/appeal": () => ({
    path: `/complaints/${w.complaint}/appeal`,
    body: { reason: WHY },
    by: "buyer",
    owner: STEP,
  }),
  // The stranger has even seen the code that went to the owner.
  "POST /me/contacts/changes/{id}": () => ({
    path: `/me/contacts/changes/${w.contact}`,
    body: { code: t.codeFor(w.email) },
    by: "buyer",
    stranger: "CODE_WRONG",
  }),
  "POST /me/contacts/changes/{id}/close-empty": () => ({
    path: `/me/contacts/changes/${w.taken}/close-empty`,
    body: { close: "other" },
    by: "buyer",
    stranger: STEP,
  }),
  "DELETE /me/contacts/changes/{id}": () => ({ path: `/me/contacts/changes/${w.contact}`, by: "buyer" }),
  "POST /me/notifications/{id}/read": () => ({ path: `/me/notifications/${w.notice}/read`, by: "buyer" }),
  "GET /me/data-requests/{id}/link": () => ({ path: `/me/data-requests/${w.copy}/link`, by: "buyer" }),
  // The signed link of the owner, which somebody else got hold of.
  "GET /me/data-requests/{id}/file": async () => ({
    path: (await w.buyer.get(`/me/data-requests/${w.copy}/link`)).body.url.replace("/v1", ""),
    by: "buyer",
  }),

  "POST /offers/{id}/hand-over": () => ({
    path: `/offers/${w.project.offerId}/hand-over`,
    body: { to: w.colleague.id },
  }),
  "PATCH /office/members/{id}": () => ({
    path: `/office/members/${w.colleague.id}`,
    body: { role: "manager", mayList: true, mayChat: true, mayNumbers: true },
  }),
  "POST /me/office-invites/{id}": () => ({
    path: `/me/office-invites/${w.invites[0]}`,
    body: { answer: "no" },
    by: "buyer",
  }),
  "DELETE /office/invites/{id}": () => ({ path: `/office/invites/${w.invites[1]}` }),
  "DELETE /office/addresses/{id}": () => ({ path: `/office/addresses/${w.address}` }),
  "DELETE /office/keys/{id}": () => ({ path: `/office/keys/${w.key.id}` }),
  "DELETE /office/members/{id}": () => ({ path: `/office/members/${w.seller.id}`, owner: "LAST_OWNER" }),
  "DELETE /auth/passkeys/{id}": () => ({
    path: `/auth/passkeys/${Buffer.from(w.seller.id).toString("base64url")}`,
  }),

  "POST /me/sale-reports/{id}": () => ({ path: `/me/sale-reports/${w.sale}`, body: { answer: "no" } }),
  "POST /me/deals/{id}": () => ({ path: `/me/deals/${w.deal}`, body: { answer: "yes" } }),
  "POST /me/deals/{id}/paper": ({ checklist }) => ({
    path: `/me/deals/${w.deal}/paper`,
    body: { documentId: checklist },
  }),
  "DELETE /media/{id}": () => ({ path: `/media/${w.photo}` }),
  "POST /offers/{id}/close": () => ({ path: `/offers/${w.live.offerId}/close`, body: { reason: "withdrawn" } }),
  "POST /offers/{id}/reopen": () => ({ path: `/offers/${w.live.offerId}/reopen` }),
  "DELETE /auth/sessions/{id}": () => ({ path: `/auth/sessions/${w.session}`, by: "colleague" }),
});

/** Listings and chats of an office go from one colleague to another, so that nothing leaves with a person. */
import { asPerson, bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { keyedHashes } from "../../crypto.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { notify } from "../../notify.ts";
import { sellerChanged } from "../../public-change.ts";
import { evaluateOffer, evaluateSeller, setStatus } from "../../publishing.ts";
import { recountStorage } from "../../storage.ts";
import { endChatCalls } from "../calls.ts";
import { ownContact } from "../identity.ts";
import { OPEN } from "../offers.ts";
import { identityChecked, membersOf } from "./shared.ts";

/** Papers that only this listing or the office needs go along. One that proves something else stays. */
async function giveFiles(trx: Trx, from: string, to: string, documents: string[]) {
  if (!documents.length) return;
  await sql`select give_papers(${documents}::uuid[], ${from}::uuid, ${to}::uuid)`.execute(trx);
}

async function giveOffer(
  trx: Trx,
  offer: { id: string; propertyId: string; intent: "sale" | "rent"; status: string },
  from: string,
  to: string,
  strict: boolean,
) {
  // One open offer for each seller, property and intent.
  if ((OPEN as readonly string[]).includes(offer.status)) {
    await lock(trx, `offer|${offer.propertyId}|${to}|${offer.intent}`);
    const twin = await trx
      .selectFrom("offer")
      .where("propertyId", "=", offer.propertyId)
      .where("sellerId", "=", to)
      .where("intent", "=", offer.intent)
      .where("status", "in", [...OPEN])
      .select("id")
      .executeTakeFirst();
    if (twin && strict) throw new AppError("ALREADY_LISTED", { extra: { offerId: twin.id } });
    if (twin) await setStatus(trx, offer.id, "closed", "withdrawn");
  }
  // As the seller, because the program itself does not see chats.
  await asPerson(from, async () => {
    const chats = await trx.selectFrom("conversation").where("offerId", "=", offer.id).select("id").execute();
    for (const { id } of chats) await endChatCalls(trx, from, id);
  });
  await trx
    .updateTable("offer")
    .set((eb) => ({ sellerId: to, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", offer.id)
    .execute();
  await sql`select give_chats(${offer.id}::uuid, ${from}::uuid, ${to}::uuid)`.execute(trx);
  const { rows } = await sql<{ id: string }>`
    select document_id as id from authority where offer_id = ${offer.id} and document_id is not null
    union select document_id from offer_paper where offer_id = ${offer.id} and document_id is not null`.execute(trx);
  await giveFiles(
    trx,
    from,
    to,
    rows.map((row) => row.id),
  );
  await evaluateOffer(trx, offer.id);
}

/** One listing, or all of a colleague, with their chats. */
export const handOver = bySystem(
  async (trx: Trx, officeId: string, from: string, to: string, by: string | null, offerId?: string) => {
    let query = trx
      .selectFrom("offer")
      .where("organisationId", "=", officeId)
      .where("sellerId", "=", from)
      .select(["id", "propertyId", "intent", "status"])
      .orderBy("id")
      .forUpdate();
    if (offerId) query = query.where("id", "=", offerId);
    const offers = await query.execute();
    if (offerId && !offers.length) throw new AppError("NOT_FOUND");
    for (const offer of offers) {
      await giveOffer(trx, offer as typeof offer & { intent: "sale" | "rent" }, from, to, offerId !== undefined);
    }
    if (!offers.length) return 0;
    for (const person of [from, to]) {
      await recountStorage(trx, person);
      await sellerChanged(trx, person);
    }
    const about = offerId ? { offerId } : {};
    await audit(trx, by, "office.hand_over", { type: "organisation", id: officeId }, null, {
      from,
      to,
      offers: offers.map((offer) => offer.id),
    });
    if (to !== by)
      await notify(trx, to, "offers", "office_handed_over", `handed:${offers[0]!.id}:${to}:${Date.now()}`, about);
    return offers.length;
  },
);

/** The last person closes the office. What they offered there is their own again. */
async function close(trx: Trx, officeId: string, accountId: string) {
  await trx.updateTable("offer").set({ organisationId: null }).where("organisationId", "=", officeId).execute();
  await sql`select free_chats(${officeId}::uuid)`.execute(trx);
  await trx.updateTable("verification").set({ organisationId: null }).where("organisationId", "=", officeId).execute();
  await trx.deleteFrom("organisationInvite").where("organisationId", "=", officeId).execute();
  await trx.updateTable("organisation").set({ closedAt: now }).where("id", "=", officeId).execute();
  await evaluateSeller(trx, accountId);
}

/** Who left invites nobody any more, and an invitation from before does not bring them back. */
async function dropInvites(trx: Trx, officeId: string, accountId: string) {
  const own = await asPerson(accountId, () => ownContact(trx));
  const hashes = [own.phone, own.email].flatMap((value) => (value ? keyedHashes(value) : []));
  await trx
    .deleteFrom("organisationInvite")
    .where("organisationId", "=", officeId)
    .where("answeredAt", "is", null)
    .where((eb) =>
      eb.or([eb("invitedBy", "=", accountId), ...(hashes.length ? [eb("contactHash", "in", hashes)] : [])]),
    )
    .execute();
}

/**
 * Ends the work of a person in an office. `to` takes over their listings, chats and the registrations
 * they sent. Without it an owner does. `anyway` is for an account that ends: another becomes the owner.
 */
export const leave = bySystem(
  async (
    trx: Trx,
    office: { id: string },
    accountId: string,
    { to, by, anyway = false }: { to?: string; by: string | null; anyway?: boolean },
  ) => {
    await lock(trx, `office|${office.id}`);
    const all = await membersOf(trx, office.id).select(identityChecked.as("checked")).execute();
    const leaver = all.find((member) => member.id === accountId);
    if (!leaver) throw new AppError("NOT_FOUND");
    const others = all.filter((member) => member.id !== accountId);
    const order = ["owner", "manager", "member"];
    const [head] = [...others].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    const end = () =>
      trx
        .updateTable("organisationMember")
        .set({ leftAt: now })
        .where("organisationId", "=", office.id)
        .where("accountId", "=", accountId)
        .execute();
    if (!head) {
      await end();
      await close(trx, office.id, accountId);
      await audit(trx, by, "office.close", { type: "organisation", id: office.id }, null);
      return;
    }
    if (head.role !== "owner") {
      if (!anyway) throw new AppError("LAST_OWNER");
      await trx
        .updateTable("organisationMember")
        .set({ role: "owner", mayList: true, mayChat: true, mayNumbers: true })
        .where("organisationId", "=", office.id)
        .where("accountId", "=", head.id)
        .execute();
    }
    // Listings of a person whose identity is not checked leave public view, so a checked leader goes first.
    const leaders = others.filter((member) => member.role !== "member");
    const best =
      leaders.find((member) => member === head && member.checked) ?? leaders.find((member) => member.checked);
    const next = to ? others.find((member) => member.id === to) : (best ?? head);
    if (!next || (next.role === "member" && next !== head && !(next.mayList && next.mayChat))) {
      throw new AppError("BAD_REQUEST", {
        fields: { to: "Choose a colleague who may handle listings and chats" },
        problems: { to: { code: "wrong_choice" } },
      });
    }
    if (to && !next.checked) {
      const open = await trx
        .selectFrom("offer")
        .where("organisationId", "=", office.id)
        .where("sellerId", "=", accountId)
        .where("status", "in", [...OPEN])
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (open) throw new AppError("IDENTITY_NEEDED");
    }
    await dropInvites(trx, office.id, accountId);
    await handOver(trx, office.id, accountId, next.id, by);
    const sent = await trx
      .updateTable("verification")
      .set({ accountId: next.id })
      .where("organisationId", "=", office.id)
      .where("accountId", "=", accountId)
      .returning("documentId")
      .execute();
    await giveFiles(
      trx,
      accountId,
      next.id,
      sent.flatMap((row) => row.documentId ?? []),
    );
    await end();
    await audit(trx, by, "office.leave", { type: "organisation", id: office.id }, null, { person: accountId });
    if (by !== accountId)
      await notify(trx, accountId, "offers", "office_left", `left:${office.id}:${accountId}:${Date.now()}`);
  },
);

/** For an account that ends. Nobody else can be asked, so an owner takes everything over. */
export const leaveAnyOffice = bySystem(async (trx: Trx, accountId: string): Promise<void> => {
  const office = await trx
    .selectFrom("organisationMember")
    .where("accountId", "=", accountId)
    .where("leftAt", "is", null)
    .select("organisationId as id")
    .executeTakeFirst();
  if (office) await asPerson(accountId, () => leave(trx, office, accountId, { by: accountId, anyway: true }));
});

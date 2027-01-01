/**
 * Brings in the rows of the started files, a few at a time. Each row is one transaction that makes
 * the listing and marks the row, so a run that stops goes on where it was.
 */
import { randomUUID } from "node:crypto";
import { asSystem } from "../../acting.ts";
import { asAccount, type Db, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { remove, save, withCopy } from "../../files.ts";
import type { Person } from "../../http.ts";
import { today } from "../../india.ts";
import { enqueue, mediaJob } from "../../jobs.ts";
import { notify, tellAdmins } from "../../notify.ts";
import { StoreDown } from "../../object-store.ts";
import { officeFor } from "../../office.ts";
import { stateOf } from "../../restriction.ts";
import { settings } from "../../settings.ts";
import { ensureRoom } from "../../storage.ts";
import { addFile } from "../media.ts";
import { agreed, forOffice, type Listing, saveOffer } from "../offers.ts";
import { listing, type Problem, problemsOf } from "./check.ts";
import { BadArchive, FAULTS, withArchive } from "./zip.ts";

/** Rows of one file in one run. */
export const BATCH = 25;
/** After so many faults of our own a row is given up. */
const TRIES = 3;
/** What ends by itself, so the run waits and tries again. */
const WAITS = new Set(["TOO_MANY", "ACCOUNT_FULL", "TRY_LATER"]);

export interface Run {
  id: string;
  accountId: string;
}

/**
 * How many more listings this person may bring in today. The larger number is for one whose earlier
 * listings, at least as many as the first number, mostly passed their checks.
 */
export async function dayRoom(trx: Trx, accountId: string): Promise<{ perDay: number; left: number }> {
  const { firstPerDay, provenPerDay, provenShare } = settings.imports;
  const { rows } = await sql<{ passed: number; failed: number; done: number }>`
    select
      count(*) filter (where o.published_at is not null and o.status <> 'removed')::int as passed,
      count(*) filter (where o.status = 'removed' or (o.published_at is null and exists (
        select 1 from offer_check c where c.offer_id = o.id and c.result = 'failed')))::int as failed,
      (select count(*) from listing_import_row r join listing_import i on i.id = r.import_id
        where i.account_id = ${accountId} and r.done_at >= ${today}::timestamp at time zone 'Asia/Kolkata')::int as done
    from offer o where o.seller_id = ${accountId}`.execute(trx);
  const { passed, failed, done } = rows[0]!;
  const proven = passed >= firstPerDay && passed >= provenShare * (passed + failed);
  const perDay = proven ? provenPerDay : firstPerDay;
  return { perDay, left: Math.max(0, perDay - done) };
}

const stopped = (db: Db, run: Run, code: string | null, end = false) =>
  asSystem(() =>
    db
      .updateTable("listingImport")
      .set({ stoppedCode: code, ...(end && { state: "failed", finishedAt: now }) })
      .where("id", "=", run.id)
      .where("state", "=", "running")
      .execute(),
  );

interface Picture {
  id: string;
  bytes: number;
}

/**
 * Puts the pictures where an upload of them would lie. Nothing names them until the row is saved. They are added to
 * `staged` one by one, so that the caller can remove those that came before a fault.
 */
async function stage(db: Db, key: string, names: string[], staged: Picture[]): Promise<void> {
  await ensureRoom(db);
  await withCopy(key, (path) =>
    withArchive(path, async (archive) => {
      for (const name of names.slice(0, settings.upload.photo.count)) {
        const whole = archive.find(name);
        if (!whole) throw new BadArchive("damaged");
        const data = await archive.read(whole);
        const id = randomUUID();
        staged.push({ id, bytes: data.length });
        await save(`incoming/${id}`, data);
      }
    }),
  );
}

interface Facts {
  intent: string;
  sellerRole: string;
  publicPlace?: string;
  /** The seller's answer to the possible matches. */
  different?: boolean;
  propertyId?: string;
}

async function make(trx: Trx, run: Run, line: number, pictures: Picture[]): Promise<boolean> {
  const job = await trx
    .selectFrom("listingImport")
    .where("id", "=", run.id)
    .where("state", "=", "running")
    .select("organisationId")
    .forShare()
    .executeTakeFirst();
  const row =
    job &&
    (await trx
      .selectFrom("listingImportRow")
      .where("importId", "=", run.id)
      .where("line", "=", line)
      .where("state", "=", "waiting")
      .select("facts")
      .forUpdate()
      .skipLocked()
      .executeTakeFirst());
  if (!row) return false;
  const facts = row.facts as unknown as Facts;
  // The right for the office may have been taken back since the file was checked.
  if (job.organisationId && forOffice(facts.sellerRole) && (await officeFor(trx, "list")) !== job.organisationId) {
    throw new AppError("OFFICE_RIGHT");
  }
  const person = { id: run.accountId } as Person;
  const parsed = listing.safeParse(facts);
  // The rules of the form can have changed since the test run.
  if (!parsed.success) throw new AppError("BAD_REQUEST");
  const { property, ...rest } = parsed.data;
  const chosen: Listing = facts.propertyId
    ? { ...rest, propertyId: facts.propertyId, different: false }
    : { ...rest, property, different: facts.different === true };
  const { id: offerId } = await saveOffer(trx, person, agreed(facts.publicPlace), chosen);
  for (const picture of pictures) {
    const file = await addFile(trx, { id: offerId, sellerId: person.id }, "photo", {
      id: picture.id,
      bytes: picture.bytes,
      uploadedBytes: picture.bytes,
      state: "checking",
    });
    await enqueue(trx, mediaJob("photo"), { mediaId: file.id });
  }
  await trx
    .updateTable("listingImportRow")
    .set({ state: "made", offerId, problems: "[]", doneAt: now })
    .where("importId", "=", run.id)
    .where("line", "=", line)
    .execute();
  return true;
}

const refused = (db: Db, run: Run, line: number, state: "match" | "refused", problems: Problem[]) =>
  asSystem(() =>
    db
      .updateTable("listingImportRow")
      .set({ state, problems: JSON.stringify(problems) })
      .where("importId", "=", run.id)
      .where("line", "=", line)
      .where("state", "=", "waiting")
      .execute(),
  );

const FAULT: Problem = {
  field: "",
  code: "failed",
  en: "This row could not be brought in because of a fault on our side. Add the listing by hand.",
  hi: "हमारी ओर की गड़बड़ी से यह पंक्ति नहीं जुड़ सकी। लिस्टिंग हाथ से जोड़ें।",
};

/** Counts a fault that says nothing about the row. True when it was the last try. */
const giveUp = (db: Db, run: Run, line: number): Promise<boolean> =>
  asSystem(() =>
    db.transaction().execute(async (trx) => {
      const row = await trx
        .updateTable("listingImportRow")
        .set((eb) => ({ tries: eb("tries", "+", 1) }))
        .where("importId", "=", run.id)
        .where("line", "=", line)
        .where("state", "=", "waiting")
        .returning("tries")
        .executeTakeFirst();
      if (!row || row.tries < TRIES) return false;
      await tellAdmins(trx, "work_set_aside", `import:${run.id}:${line}`, { importId: run.id, line });
      return true;
    }),
  );

/** False when this file has nothing more to do now. */
async function nextRow(db: Db, run: Run): Promise<boolean> {
  const found = await asSystem(() =>
    db
      .selectFrom("listingImportRow")
      .innerJoin("listingImport", "listingImport.id", "listingImportRow.importId")
      .where("importId", "=", run.id)
      .where("listingImportRow.state", "=", "waiting")
      .where("listingImport.state", "=", "running")
      .select(["line", "pictures", "archiveKey"])
      .orderBy("line")
      .limit(1)
      .executeTakeFirst(),
  );
  if (!found) return false;
  const { left } = await asSystem(() => db.transaction().execute((trx) => dayRoom(trx, run.accountId)));
  if (!left) {
    await stopped(db, run, "DAY_FULL");
    return false;
  }
  const pictures: Picture[] = [];
  try {
    if (found.pictures.length) await stage(db, found.archiveKey!, found.pictures, pictures);
    await asAccount(db, run.accountId, (trx) => make(trx, run, found.line, pictures));
    return true;
  } catch (error) {
    for (const { id } of pictures) await remove(`incoming/${id}`);
    // A file whose content does not fit what the archive said of it shows itself only when it is read.
    if (error instanceof BadArchive) {
      const [en, hi] = FAULTS[error.fault];
      await refused(db, run, found.line, "refused", [{ field: "pictures", code: "archive", en, hi }]);
      return true;
    }
    if (!(error instanceof AppError)) {
      if (error instanceof StoreDown || !(await giveUp(db, run, found.line))) throw error;
      console.error("import", run.id, found.line, error);
      await refused(db, run, found.line, "refused", [FAULT]);
      return true;
    }
    if (WAITS.has(error.code)) await stopped(db, run, error.code);
    else if (error.code === "OFFICE_RIGHT") await stopped(db, run, error.code, true);
    else {
      const state = error.code === "POSSIBLE_MATCH" ? "match" : "refused";
      await refused(db, run, found.line, state, problemsOf(error));
      return true;
    }
    return false;
  }
}

/** Ends a run with nothing left to do, tells the person, and lets go of an archive no row still needs. */
async function finish(db: Db, run: Run): Promise<void> {
  const key = await asSystem(() =>
    db.transaction().execute(async (trx) => {
      const job = await trx
        .selectFrom("listingImport")
        .where("id", "=", run.id)
        .where("state", "=", "running")
        .select("archiveKey")
        .forUpdate()
        .executeTakeFirst();
      if (!job) return null;
      const open = await trx
        .selectFrom("listingImportRow")
        .where("importId", "=", run.id)
        .where("state", "in", ["waiting", "match"])
        .select("state")
        .execute();
      if (open.some((row) => row.state === "waiting")) return null;
      await trx
        .updateTable("listingImport")
        .set({ state: "done", finishedAt: now, stoppedCode: null, ...(!open.length && { archiveKey: null }) })
        .where("id", "=", run.id)
        .execute();
      await notify(trx, run.accountId, "offers", "import_done", `import:${run.id}`, { page: `import/${run.id}` });
      return open.length ? null : job.archiveKey;
    }),
  );
  if (key) await remove(key);
}

async function runOne(db: Db, run: Run, most: number): Promise<void> {
  const account = await asSystem(() =>
    db
      .selectFrom("account")
      .where("id", "=", run.accountId)
      .select(["status", "deleteAfter"])
      .executeTakeFirstOrThrow(),
  );
  // Only who may add a listing by hand may have one added from a file.
  if (stateOf(account) !== "active") {
    await stopped(db, run, "RESTRICTED", true);
    return;
  }
  await stopped(db, run, null);
  for (let done = 0; done < most; done++) if (!(await nextRow(db, run))) break;
  await finish(db, run);
}

/** So many files at once, and one of each office, or of each person without one. */
const AT_ONCE = 2;

export async function runImports(db: Db, most = BATCH): Promise<void> {
  const runs = await asSystem(() =>
    db
      .selectFrom("listingImport")
      .where("state", "=", "running")
      .select(["id", "accountId", "organisationId"])
      .orderBy("startedAt")
      .execute(),
  );
  const owners = [...Map.groupBy(runs, (run) => run.organisationId ?? run.accountId).values()];
  const failures: unknown[] = [];
  const lane = async () => {
    for (let files = owners.shift(); files; files = owners.shift()) {
      // One broken file must not stop the others.
      for (const run of files) await runOne(db, run, most).catch((error) => failures.push(error));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
  if (failures.length) throw new AggregateError(failures, `${failures.length} files could not be brought in`);
}

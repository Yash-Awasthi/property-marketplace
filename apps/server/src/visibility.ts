/** The one place that decides whether a property is shown to the public, and how much of it. */
import { bySystem } from "./acting.ts";
import { type Db, sql } from "./db.ts";
import { AppError } from "./errors.ts";
import { settings, switches } from "./settings.ts";

export type Shown = {
  /** "closed": no approved offer is left, so no address, pin, photos or descriptions. */
  page: "public" | "closed";
  /** False: latitude and longitude are those of the locality, and there is no boundary. */
  exactPlace: boolean;
  centre: { latitude: number; longitude: number };
};
export type Visibility = Shown | { page: "hidden"; movedTo: string | null };

const HIDDEN: Visibility = { page: "hidden", movedTo: null };

interface Found {
  id: string;
  mergedInto: string | null;
  latitude: number;
  longitude: number;
  live: boolean;
  agreed: boolean;
  published: boolean;
  ended: boolean;
}

function decide({ mergedInto, latitude, longitude, live, agreed, published, ended }: Found): Visibility {
  if (mergedInto) return { page: "hidden", movedTo: mergedInto };
  const centre = { latitude, longitude };
  if (live) return { page: "public", exactPlace: switches.exactPin && agreed, centre };
  return published && !ended ? { page: "closed", exactPlace: false, centre } : HIDDEN;
}

export const visibilityOf = bySystem(lookUp);
async function lookUp(db: Db, ids: string[]): Promise<Map<string, Visibility>> {
  if (!ids.length) return new Map();
  // public_until, when it is set, replaces the period counted from the day the last offer left public view.
  const { rows } = await sql<Found>`
    select p.id, p.merged_into, l.latitude, l.longitude,
      exists (select 1 from offer o where o.property_id = p.id and o.status = 'live') as live,
      exists (select 1 from offer o where o.property_id = p.id and o.status = 'live' and o.public_place_agreed_at is not null) as agreed,
      exists (select 1 from offer o where o.property_id = p.id and o.published_at is not null) as published,
      coalesce(coalesce(p.public_until, (
        select max(e.recorded_at) + make_interval(days => ${settings.closedPageDays})
        from offer_event e join offer o on o.id = e.offer_id where o.property_id = p.id and e.from_status = 'live'
      )) <= now(), false) as ended
    from property p join locality l on l.id = coalesce(p.area_id, p.locality_id)
    where p.id = any(${ids}::uuid[])`.execute(db);
  return new Map(rows.map((row) => [row.id, decide(row)]));
}

export const visibility = async (db: Db, id: string) => (await visibilityOf(db, [id])).get(id) ?? HIDDEN;

/** For routes that answer only about a property that has a page. */
export async function shownProperty(db: Db, id: string): Promise<Shown> {
  const seen = await visibility(db, id);
  if (seen.page === "hidden") throw new AppError("NOT_FOUND");
  return seen;
}

/** Cards of saved and compared lists, cut down to what each property may show. */
export async function shownCards<T extends { id: string }>(db: Db, cards: T[]) {
  const seen = await visibilityOf(
    db,
    cards.map((card) => card.id),
  );
  return cards.flatMap((card) => {
    const found = seen.get(card.id);
    if (!found || found.page === "hidden") return [];
    const { page, exactPlace, centre } = found;
    const closed = page === "closed" && { typedAddress: "", details: {}, photo: null, photos: [], photoCount: 0 };
    return [{ ...card, ...closed, ...(!exactPlace && centre), page, exactPlace }];
  });
}

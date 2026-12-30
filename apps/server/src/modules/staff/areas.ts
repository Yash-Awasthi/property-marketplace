/** Areas learned from what sellers type. Staff only join and separate names that the rules got wrong. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { soundsOf } from "../../names.ts";
import { searchKeys } from "../../place-file.ts";
import { forgetNames } from "../search.ts";
import { reason } from "./shared.ts";

const load = async (trx: Trx, id: string) => {
  const area = await trx
    .selectFrom("locality")
    .where("id", "=", id)
    .where("kind", "=", "locality")
    .where("mergedInto", "is", null)
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!area) throw new AppError("NOT_FOUND");
  return area;
};

export function areas(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/areas", async (request) => {
    staff(request);
    const { city } = z.object({ city: z.uuid().optional() }).parse(request.query);
    const { rows: items } = await sql`
      select l.id, l.name_en, l.name_hi, l.aliases, l.learned, l.radius_km, c.id as city_id, c.name_en as city_en,
        (select count(*)::int from property p where p.area_id = l.id) as properties
      from locality l join locality c on c.id = l.parent_id
      where l.kind = 'locality' and l.merged_into is null
        and (l.learned or exists (select 1 from property p where p.area_id = l.id))
        and (${city ?? null}::uuid is null or c.id = ${city ?? null})
      order by c.name_en, l.name_en limit 1000`.execute(db);
    return { items };
  });

  /** Searches of the last weeks in which something was not understood or not found, the most frequent first. */
  app.get("/staff/search-misses", async (request) => {
    staff(request);
    const { rows: items } = await sql`
      select m.said, max(m.rest) as rest, sum(m.times)::int as times, max(m.day)::text as last, max(c.name_en) as city
      from search_miss m left join locality c on c.id = m.city_id
      group by m.said order by times desc, last desc limit 200`.execute(db);
    return { items };
  });

  app.post("/staff/areas/:id/join", async (request) => {
    staff(request);
    const { id } = idParam.parse(request.params);
    const body = z.object({ into: z.uuid(), reason }).parse(request.body);
    if (body.into === id) throw new AppError("BAD_REQUEST");
    await change(request, async (trx, person) => {
      await lock(trx, "areas");
      const [from, into] = [await load(trx, id), await load(trx, body.into)];
      // An official place keeps its page and its code. Only a learned name goes into another place of the same town.
      if (!from.learned || from.parentId !== into.parentId) throw new AppError("WRONG_STEP");
      const names = [from.nameEn, from.nameHi, ...from.aliases].filter((name) => name !== null);
      const aliases = [...new Set([...into.aliases, ...names])].filter((n) => n !== into.nameEn && n !== into.nameHi);
      await trx
        .updateTable("locality")
        .set({ aliases, searchKeys: searchKeys([into.nameEn, into.nameHi, ...aliases]) })
        .where("id", "=", into.id)
        .execute();
      await trx
        .updateTable("locality")
        .set({ mergedInto: into.id })
        .where((eb) => eb.or([eb("id", "=", id), eb("mergedInto", "=", id)]))
        .execute();
      await trx.updateTable("property").set({ areaId: into.id }).where("areaId", "=", id).execute();
      // Who wrote about both keeps the review of the place that stays.
      await sql`update locality_review r set locality_id = ${into.id} where locality_id = ${id}
        and not exists (select 1 from locality_review o where o.locality_id = ${into.id} and o.author_id = r.author_id)`.execute(
        trx,
      );
      await audit(trx, person.id, "area.join", { type: "locality", id }, body.reason, { into: into.id });
    });
    forgetNames();
    return { joined: true };
  });

  app.post("/staff/areas/:id/separate", async (request) => {
    staff(request);
    const { id } = idParam.parse(request.params);
    const body = z.object({ name: z.string().trim().min(2).max(80), reason }).parse(request.body);
    await change(request, async (trx, person) => {
      await lock(trx, "areas");
      const area = await load(trx, id);
      const own = new Set([area.nameEn, area.nameHi].flatMap((name) => (name ? soundsOf(name) : [])));
      const sounds = soundsOf(body.name);
      // What sounds like the area's own name cannot be told apart by its sound.
      if (!sounds.length || sounds.some((sound) => own.has(sound))) throw new AppError("WRONG_STEP");
      const aliases = area.aliases.filter((alias) => !soundsOf(alias).some((sound) => sounds.includes(sound)));
      await trx
        .updateTable("locality")
        .set({
          aliases,
          notNames: [...new Set([...area.notNames, ...sounds])],
          searchKeys: searchKeys([area.nameEn, area.nameHi, ...aliases]),
        })
        .where("id", "=", id)
        .execute();
      const held = await trx
        .selectFrom("property")
        .where("areaId", "=", id)
        .where("areaName", "is not", null)
        .select(["id", "areaName"])
        .execute();
      const wrong = held.filter((one) => soundsOf(one.areaName!).some((sound) => sounds.includes(sound)));
      // The next run gives these an area of their own when enough sellers use the name.
      if (wrong.length) {
        await trx
          .updateTable("property")
          .set({ areaId: null })
          .where(
            "id",
            "in",
            wrong.map((one) => one.id),
          )
          .execute();
      }
      await audit(trx, person.id, "area.separate", { type: "locality", id }, body.reason, { name: body.name });
    });
    forgetNames();
    return { separated: true };
  });

  /** The places that people of a city also mean. Set when a city opens. */
  app.put("/staff/cities/:id/around", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z.object({ places: z.array(z.uuid()).max(50), reason }).parse(request.body);
    await change(request, async (trx, person) => {
      const city = await trx
        .selectFrom("locality")
        .where("id", "=", id)
        .where("kind", "=", "city")
        .select("id")
        .executeTakeFirst();
      if (!city) throw new AppError("NOT_FOUND");
      const found = body.places.length
        ? await trx
            .selectFrom("locality")
            .where("id", "in", body.places)
            .where("kind", "in", ["city", "locality"])
            .where("id", "!=", id)
            .select("id")
            .execute()
        : [];
      if (found.length !== new Set(body.places).size) throw new AppError("BAD_REQUEST");
      await trx.deleteFrom("cityAround").where("cityId", "=", id).execute();
      if (found.length) {
        await trx
          .insertInto("cityAround")
          .values(found.map((place) => ({ cityId: id, placeId: place.id })))
          .execute();
      }
      await audit(trx, person.id, "city.around", { type: "locality", id }, body.reason, { places: body.places });
    });
    return { saved: true };
  });
}

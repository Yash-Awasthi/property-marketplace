import type { FastifyInstance } from "fastify";
import { sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { staff } from "../../http.ts";
import { LEAST, MONTHS } from "../../reporting.ts";
import { switches } from "../../settings.ts";

export function figures(app: FastifyInstance) {
  app.get("/staff/figures", async (request) => {
    staff(request, "admin");
    if (!switches.figures) throw new AppError("SWITCHED_OFF");
    const items = await app.db
      .selectFrom("reportFigure")
      .where(sql<boolean>`month > now() - make_interval(months => ${MONTHS + 1}::int)`)
      .select(["figure", "city", "type"])
      .select(sql<string>`to_char(month, 'YYYY-MM')`.as("month"))
      .select(sql<number>`value::float8`.as("value"))
      .orderBy("month", "desc")
      .orderBy("figure")
      .execute();
    return { items, least: LEAST };
  });
}

import type { FastifyInstance } from "fastify";

export function trustReport(app: FastifyInstance) {
  const { db } = app;

  app.get("/trust-report", async () => {
    const months = await db
      .selectFrom("trustReport")
      .select(["month", "figures", "method", "publishedAt"])
      .orderBy("month", "desc")
      .limit(37)
      .execute();
    return {
      items: months.filter((report) => report.publishedAt).slice(0, 36),
      /** The month that has not ended, counted so far. */
      running: months.find((report) => !report.publishedAt) ?? null,
    };
  });
}

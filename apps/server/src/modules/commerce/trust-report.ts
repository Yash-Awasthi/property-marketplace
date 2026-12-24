import type { FastifyInstance } from "fastify";

export function trustReport(app: FastifyInstance) {
  const { db } = app;

  app.get("/trust-report", async () => {
    const items = await db
      .selectFrom("trustReport")
      .where("publishedAt", "is not", null)
      .select(["month", "figures", "method", "publishedAt"])
      .orderBy("month", "desc")
      .limit(36)
      .execute();
    return { items };
  });
}

import { createHash, timingSafeEqual } from "node:crypto";
import type { APIRoute } from "astro";
import { forget } from "@/lib/kept";

const mark = (text: string) => createHash("sha256").update(text).digest();

/** The worker says here which kept answers are out of date. Without the secret this address does not exist. */
export const POST: APIRoute = async ({ request }) => {
  const secret = process.env.REFRESH_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(mark(given), mark(`Bearer ${secret}`))) return new Response(null, { status: 404 });
  const body = (await request.json().catch(() => null)) as { names?: unknown } | null;
  if (!Array.isArray(body?.names)) return new Response(null, { status: 400 });
  forget(body.names.map(String));
  return new Response(null, { status: 204 });
};

/**
 * A page cannot set its own status, so a property that was removed gets 410 here. The page is the same
 * one, which says so and links to the locality. The answer asked for is the one the page then uses.
 */
import { type NextRequest, NextResponse } from "next/server";
import { ask, namesOf } from "@/lib/kept";
import { idAtEnd } from "@/lib/paths";

export const config = { matcher: "/:lang(en|hi)/property/:slug" };

export async function proxy(request: NextRequest) {
  const [, lang, , slug = ""] = request.nextUrl.pathname.split("/");
  const id = idAtEnd(slug);
  // Moves inside the site ask for data only, and keep their status.
  if (!id || request.headers.has("rsc")) return NextResponse.next();
  const path = `/properties/${id}`;
  const from = request.headers.get("x-forwarded-for");
  const property = await ask<{ page?: string }>(`${lang}${path}`, path, namesOf(path), {
    "accept-language": lang!,
    "user-agent": "website (preview)",
    ...(from && { "x-forwarded-for": from }),
  }).catch(() => null);
  return property?.page === "closed" ? NextResponse.rewrite(request.nextUrl, { status: 410 }) : NextResponse.next();
}

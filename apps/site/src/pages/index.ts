import type { APIRoute } from "astro";

export const GET: APIRoute = ({ request, redirect }) =>
  redirect(request.headers.get("accept-language")?.startsWith("hi") ? "/hi" : "/en", 307);

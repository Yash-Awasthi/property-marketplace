import type { APIRoute } from "astro";
import { POST as clear } from "@/app/refresh/route";

export const POST: APIRoute = ({ request }) => clear(request);

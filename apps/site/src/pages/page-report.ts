import type { APIRoute } from "astro";
import { POST as report } from "@/app/page-report/route";

export const POST: APIRoute = ({ request }) => report(request);

import type { APIRoute } from "astro";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";

/** Passes a request of the browser on to the API. It carries no WebSocket. */
export const ALL: APIRoute = async ({ request, url, clientAddress }) => {
  const headers = new Headers(request.headers);
  for (const name of ["host", "connection", "transfer-encoding", "accept-encoding"]) headers.delete(name);
  if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", clientAddress);
  const answer = await fetch(`${API_URL}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body: request.body,
    redirect: "manual",
    duplex: "half",
  } as RequestInit);
  const back = new Headers(answer.headers);
  for (const name of ["connection", "transfer-encoding", "content-encoding", "content-length"]) back.delete(name);
  return new Response(answer.body, { status: answer.status, headers: back });
};

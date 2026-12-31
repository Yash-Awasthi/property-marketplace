import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "../help.ts";
import { requests } from "./world.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

/**
 * Pages that anyone may read as often as they like, each with the reason. A new page is not in here, so it
 * needs a limit (`config: { reads: … }`) or a line that says why copying it does no harm.
 */
const FREE: Record<string, string> = {
  "/features": "the same short answer for all",
  "/live": "the check of the machine that runs the server",
  "/states": "the same short list for all",
  "/cities": "the same short list for all",
  "/districts": "the same short list for all",
  "/budgets": "the same short list for all",
  "/place-steps": "the same short list for all",
  "/map-names": "the same short list for all",
  "/listing-prices": "our own prices",
  "/dev/last-text": "not there on the real site",
  "/whatsapp/notices": "the first greeting of WhatsApp, answered without the database",
  "/auth/office/start": "leads to the system of an office",
  "/auth/office/callback": "comes back from the system of an office",
  "/shared-visits/{token}": "nobody can guess the word in the link",
  "/complaints/{number}": "has a stricter limit of its own, because a code could be guessed",
  "/documents/{id}/file": "nobody can guess the signature in the link",
  "/documents/{id}/pages/{page}": "nobody can guess the signature in the link",
};

const open = requests().filter(({ method, who }) => method === "GET" && who.startsWith("Anyone"));

const counted = async (path: string) => {
  const visitor = t.client();
  const url = path.replace(/\{(\w+)\}/g, (_, name) =>
    name === "id" ? crypto.randomUUID() : name === "number" || name === "page" ? "1" : "x",
  );
  await visitor.get(url);
  const { rowCount } = await t.owner.query("select from rate_limit where bucket like 'read:%:' || $1 || ':%'", [
    visitor.ip,
  ]);
  return rowCount! > 0;
};

test("the whole market cannot be copied page by page: every open page counts its readers", async () => {
  expect(open.length).toBeGreaterThan(40);
  const unlimited: string[] = [];
  for (const { path } of open) if (!(path in FREE) && !(await counted(path))) unlimited.push(path);
  expect(unlimited).toEqual([]);
});

test("the list of free pages holds no page that is gone or counted by now", async () => {
  const paths = new Set(open.map(({ path }) => path));
  const stale: string[] = [];
  for (const path of Object.keys(FREE)) if (!paths.has(path) || (await counted(path))) stale.push(path);
  expect(stale).toEqual([]);
});

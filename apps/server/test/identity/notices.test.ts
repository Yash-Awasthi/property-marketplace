import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { startTest, type Test } from "../help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("security notices cannot be switched off", async () => {
  const person = await t.signIn("Notices");
  const off = await person.put("/me/notification-choices", {
    choices: [{ topic: "security", channel: "site", enabled: false }],
  });
  expect(off.status).toBe(400);
  const sms = await person.put("/me/notification-choices", {
    choices: [{ topic: "messages", channel: "browser", enabled: false }],
  });
  expect(sms.body.topics.messages).toEqual(["site"]);
});

test("the unread number counts every notice, and they are read one by one or all", async () => {
  const person = await t.signIn("Many");
  const other = await t.signIn("Other");
  await t.owner.query(
    `insert into notification (account_id, dedupe_key, channel, template, sent_at)
     select $1, 'many:' || n, 'site', 'new_message', now() from generate_series(1, 60) n`,
    [person.id],
  );
  const list = async () => (await person.get("/me/notifications")).body;
  const first = await list();
  expect(first.items).toHaveLength(50);
  expect(first.unread).toBe(60);

  const { id } = first.items[0];
  expect((await other.post(`/me/notifications/${id}/read`)).status).toBe(404);
  expect((await person.post(`/me/notifications/${id}/read`)).status).toBe(204);
  const read = (await list()).items.find((item: { id: string }) => item.id === id);
  expect(read.readAt).not.toBeNull();
  expect((await person.post(`/me/notifications/${id}/read`)).status).toBe(204);
  const again = await list();
  expect(again.unread).toBe(59);
  expect(again.items.find((item: { id: string }) => item.id === id).readAt).toBe(read.readAt);

  expect((await person.post("/me/notifications/read")).status).toBe(204);
  expect((await list()).unread).toBe(0);
});

test("one of SMS and email stays on for security", async () => {
  const person = await t.signIn("Every channel");
  const set = (channel: string, enabled: boolean, topic = "security") =>
    person.put("/me/notification-choices", { choices: [{ topic, channel, enabled }] });
  // Without an email address the phone is the only way out.
  const alone = await set("sms", false);
  expect(alone.status).toBe(400);
  expect(alone.body.problems.security.code).toBe("security_channel");
  expect((await set("email", false)).status).toBe(200);

  await t.owner.query("update account set email_encrypted = '\\x01' where id = $1", [person.id]);
  expect((await set("email", true)).status).toBe(200);
  expect((await set("sms", false)).status).toBe(200);
  expect((await set("email", false)).status).toBe(400);
  const both = await person.put("/me/notification-choices", {
    choices: ["sms", "email"].map((channel) => ({ topic: "security", channel, enabled: false })),
  });
  expect(both.status).toBe(400);
  expect((await person.get("/me/notification-choices")).body.topics.security).toEqual(["site", "email"]);

  // Other topics can be switched off altogether.
  for (const channel of ["site", "browser", "email", "sms"]) {
    expect((await set(channel, false, "visits")).status).toBe(200);
  }
});

test("the eleventh browser takes the place of the oldest", async () => {
  const person = await t.signIn("Eleven");
  const endpoint = (n: number) => `https://fcm.googleapis.com/fcm/send/${person.id}/${n}`;
  const add = (n: number) =>
    person.post("/me/push-subscriptions", { endpoint: endpoint(n), keys: { p256dh: "a", auth: "b" } });
  for (let n = 1; n <= 10; n++) expect((await add(n)).status).toBe(204);
  // Registered again, so the second one is now the oldest.
  await add(1);
  expect((await add(11)).status).toBe(204);
  const { rows } = await t.owner.query("select endpoint from push_subscription where account_id = $1", [person.id]);
  expect(rows.map((row): string => row.endpoint).sort()).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(endpoint).sort());
});

test("a browser belongs to the session that registered it last, until it is taken back", async () => {
  const [one, two] = [await t.signIn("First here"), await t.signIn("Second here")];
  const body = { endpoint: "https://fcm.googleapis.com/fcm/send/shared", keys: { p256dh: "a", auth: "b" } };
  const kept = async () =>
    (
      await t.owner.query(
        `select p.account_id, s.account_id as session_of from push_subscription p join session s on s.id = p.session_id
         where p.endpoint = $1`,
        [body.endpoint],
      )
    ).rows;
  expect((await one.post("/me/push-subscriptions", body)).status).toBe(204);
  expect((await two.post("/me/push-subscriptions", body)).status).toBe(204);
  expect(await kept()).toEqual([{ account_id: two.id, session_of: two.id }]);
  const back = (who: typeof one) =>
    t.app.inject({
      method: "DELETE",
      url: "/v1/me/push-subscriptions",
      headers: {
        origin: env.SITE_URL,
        cookie: `${SESSION_COOKIE}=${who.cookie}`,
        "idempotency-key": crypto.randomUUID(),
      },
      payload: { endpoint: body.endpoint },
    });
  // Another account cannot take it away.
  expect((await back(one)).statusCode).toBe(204);
  expect(await kept()).toHaveLength(1);
  expect((await back(two)).statusCode).toBe(204);
  expect(await kept()).toEqual([]);
});

test("the same choice twice in one request is refused", async () => {
  const person = await t.signIn("Repeats");
  const choice = { topic: "messages", channel: "browser", enabled: false };
  const reply = await person.put("/me/notification-choices", { choices: [choice, { ...choice, enabled: true }] });
  expect(reply.status).toBe(400);
});

test("notices can go only to real browser services", async () => {
  const person = await t.signIn("Browser");
  const add = (endpoint: string) =>
    person.post("/me/push-subscriptions", { endpoint, keys: { p256dh: "a", auth: "b" } });
  expect((await add("https://fcm.googleapis.com/fcm/send/x")).status).toBe(204);
  expect((await add("https://169.254.169.254/latest")).status).toBe(400);
  expect((await add("https://googleapis.com.evil.example/x")).status).toBe(400);
});

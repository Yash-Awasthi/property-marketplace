import { afterAll, beforeAll, expect, test } from "vitest";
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

test("notices can go only to real browser services", async () => {
  const person = await t.signIn("Browser");
  const add = (endpoint: string) =>
    person.post("/me/push-subscriptions", { endpoint, keys: { p256dh: "a", auth: "b" } });
  expect((await add("https://fcm.googleapis.com/fcm/send/x")).status).toBe(204);
  expect((await add("https://169.254.169.254/latest")).status).toBe(400);
  expect((await add("https://googleapis.com.evil.example/x")).status).toBe(400);
});

import { expect, test } from "vitest";
import { REACHABLE, refusal, ruleFor, stateOf, type Who } from "../../src/restriction.ts";

test("the state of an account: a ban counts before a leave, and a leave before a restriction", () => {
  const soon = "2026-12-01T00:00:00Z";
  expect(stateOf({ status: "active", deleteAfter: null })).toBe("active");
  expect(stateOf({ status: "restricted", deleteAfter: null })).toBe("restricted");
  expect(stateOf({ status: "active", deleteAfter: soon })).toBe("leaving");
  expect(stateOf({ status: "restricted", deleteAfter: soon })).toBe("leaving");
  expect(stateOf({ status: "suspended", deleteAfter: soon })).toBe("suspended");
  expect(stateOf({ status: "deleted", deleteAfter: null })).toBe("suspended");
  expect(REACHABLE).toEqual(["active", "restricted"]);
});

test("each state may use what is left to it", () => {
  const states = ["active", "restricted", "leaving", "suspended"] as const;
  const allowed: Record<Who | "none", (string | null)[]> = {
    active: [null, "RESTRICTED", "RESTRICTED", "APPEAL_ONLY"],
    restricted: [null, null, "RESTRICTED", "APPEAL_ONLY"],
    leaving: [null, null, null, "APPEAL_ONLY"],
    appeal: [null, null, null, null],
    // A banned person in a session for the appeal is not a visitor.
    anyone: [null, null, null, "APPEAL_ONLY"],
    // Forgotten in the table, so it is closed.
    none: [null, "RESTRICTED", "RESTRICTED", "APPEAL_ONLY"],
  };
  for (const [rule, answers] of Object.entries(allowed)) {
    expect(
      states.map((state) => refusal(state, rule === "none" ? null : (rule as Who))),
      rule,
    ).toEqual(answers);
  }
});

test("the rule of a route: its own, that of the table, and then by what it does", () => {
  expect(ruleFor("POST", "/v1/offers")).toBe("active");
  expect(ruleFor("POST", "/v1/offers/:id/close")).toBe("restricted");
  expect(ruleFor("POST", "/v1/auth/codes")).toBe("anyone");
  expect(ruleFor("DELETE", "/v1/auth/sessions")).toBe("appeal");
  expect(ruleFor("POST", "/v1/auth/passkeys")).toBe("leaving");
  // The route's own word is stronger than the table.
  expect(ruleFor("POST", "/v1/offers", "anyone")).toBe("anyone");

  expect(ruleFor("GET", "/v1/me")).toBe("appeal");
  expect(ruleFor("HEAD", "/v1/me")).toBe("appeal");
  expect(ruleFor("GET", "/v1/search")).toBe("leaving");
  expect(ruleFor("HEAD", "/v1/search")).toBe("leaving");
  expect(ruleFor("GET", "/v1/staff/queues")).toBe("active");
  expect(ruleFor("POST", "/v1/staff/anything")).toBe("active");

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(ruleFor(method, "/v1/not/listed")).toBeNull();
  expect(ruleFor("POST", "/v1/me/staff/list")).toBeNull();
});

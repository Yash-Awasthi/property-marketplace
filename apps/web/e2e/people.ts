/** The invented people of the demonstration data. */
export const PEOPLE = {
  owner: "9000000001",
  broker: "9000000002",
  buyer: "9000000004",
  reviewer: "9000000005",
  secondReviewer: "9000000006",
  admin: "9000000007",
  secondAdmin: "9000000008",
} as const;
export type Who = keyof typeof PEOPLE;

export const stateOf = (who: Who) => `test-results/.people/${who}.json`;

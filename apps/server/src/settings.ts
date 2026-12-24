/** First guesses to tune during the pilot. Laws are not here: they are in the state rule sets. */
export const settings = {
  pinReviewKm: 1,
  pinRefuseKm: 10,
  matchMetres: { land: 200, building: 50 },
  matchArea: 0.1,
  boundaryAreaDifference: 0.25,
  photosNeeded: { land: 1, building: 3 },
  smallPlots: { count: 5, sqft: 2178, days: 365 },
  reconfirmDays: 14,
  expireAfterPausedDays: 30,
  newAccountHours: 24,
  newAccountConversations: 10,
  conversationsPerDay: 50,
  messagesPerMinute: 30,
  complaint: { acknowledgeHours: 48, resolveDays: 7, urgentHours: 2, takedownHours: 36, escalateAt: 0.75 },
  /** Used when a court or authority gives no time of its own. */
  orderHours: 3,
  incident: { certInHours: 6, boardHours: 72 },
  trendMinimumRecords: 30,
  documentKeepDays: 365,
  upload: {
    photo: { count: 50, bytes: 25 * 2 ** 20 },
    floor_plan: { count: 10, bytes: 25 * 2 ** 20 },
    photo_360: { count: 30, bytes: 50 * 2 ** 20 },
    video: { count: 5, bytes: 2 ** 30 },
    video_360: { count: 5, bytes: 2 ** 30 },
    model_3d: { count: 3, bytes: 200 * 2 ** 20 },
    hosted_tour: { count: 5, bytes: 0 },
    document: { count: 30, bytes: 20 * 2 ** 20 },
  },
} as const;

export const LAND = new Set(["plot", "farmland"]);
export const UNITS = new Set(["flat", "commercial_unit"]);
/** Photos that left the site but may be evidence. Their files wait in the held folder. */
export const KEPT_FILES = ["removed_by_order", "kept_aside"];

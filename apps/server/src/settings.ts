/** First guesses to tune during the pilot. Laws are not here: they are in the state rule sets. */
export const settings = {
  /** Our own state decides between one tax and two halves. The percent for adverts needs the word of an accountant. */
  /** What an advertiser pays for one person who saw the advert, on one day. */
  adverts: { viewPaise: 10 },
  tax: { homeState: "CG", advertPercent: 18 },
  /** The text a seller agrees to before the exact place is public (PUBLIC_PLACE in the website). */
  publicPlaceText: "1",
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
  /** A code or passkey used this recently counts as proof that the person is here. */
  freshMinutes: 5,
  staffAccess: { minutes: 30, alarmPerHour: 20 },
  claimMinutes: 20,
  administrators: 2,
  passkeyChallenges: 5,
  codes: { perRequester: 5, perAddress: 300, newPerAddress: 20 },
  /** Zero bits a browser must find. Each more doubles the work. 16 take a phone a few seconds. */
  smallTask: { bits: 16, mostBits: 22, minutes: 10 },
  checkMonths: { identity: 24, business: 12, live_video: 12, site_visit: 12 },
  checkReminderDays: 30,
  pauseAfterAskHours: 48,
  ownerRequests: { perDay: 3, endDays: 30 },
  saleAnswerDays: 7,
  visits: { objectHours: 72, proposalsPerDay: 10, doorNumberDays: 30 },
  /** Metres between the phone of the staff member and the pin. */
  siteVisitMetres: { land: 200, building: 50 },
  chatCloseDays: 90,
  /** Each call costs money, so one person and all together have a limit for the day. */
  /**
   * How much each thing in common says that two accounts are one person. One thing alone is never enough,
   * apart from the same identity. A family shares a phone, and an office an address.
   */
  linked: {
    weights: { identity: 70, paper: 40, picture: 25, text: 20, contact: 20, device: 20 },
    raise: 40,
    /** An address of a mobile network has many people behind it. */
    mostOnDevice: 10,
  },
  /** A copy further behind than this is not read. A change is read from the main database for longer. */
  readCopy: { behindSeconds: 5, ownChangeSeconds: 20 },
  phoneCalls: { mostSeconds: 900, perPerson: 10, perDay: 300 },
  calls: { signSeconds: 15, silentSeconds: 45, keepSignalsSeconds: 30, relayMinutes: 10 },
  deletionCancelDays: 7,
  contactStopHours: 72,
  restriction: { warnings: 3, reviewHours: 48 },
  storage: { bytes: 3 * 2 ** 30, checkedBytes: 10 * 2 ** 30, perDay: 2 ** 30 },
  /** Replaces the byte limit of a video below once uploads count what an account stores. */
  largestVideo: 300 * 2 ** 20,
  freeDiskShare: 0.15,
  hiddenFileDays: 30,
  unusedFileDays: 7,
  /** Of one hourly run that deletes old data. */
  retentionMinutes: 5,
  /** The prepared rows of the search: how many changes the worker takes at once, and how late they may be. */
  searchRows: { group: 500, lateSeconds: 10 },
  /** How long a public page may be kept, and how soon a removed one must be gone. */
  publicPage: { keepSeconds: 300, goneSeconds: 10 },
  /** How long the home page may show the same number of properties for each place and type. */
  homeCountsSeconds: 60,
  /** For search engines: addresses in one list, real listings a page needs, and how long the list of places is kept. */
  siteList: { group: 10_000, leastListings: 5, keepMinutes: 15 },
  /** The longest random wait before a browser asks for a live connection again. */
  liveBackSeconds: 60,
  screening: { firstPictures: 10, videoFrameSeconds: 5 },
  closedPageDays: 90,
  project: { unitTypes: 40, registrations: 20, progress: 60 },
  office: { members: 100, inviteDays: 14, invitesPerDay: 30 },
  /** Listings brought in by a file. The number for a day grows once earlier ones passed their checks. */
  imports: {
    rows: 500,
    fileBytes: 2 * 2 ** 20,
    archiveBytes: 2 ** 30,
    firstPerDay: 50,
    provenPerDay: 500,
    provenShare: 0.9,
  },
  /** The time to a first answer is public only when it is good and rests on enough enquiries. */
  answers: { days: 90, leastEnquiries: 10, goodShare: 0.8, goodMinutes: 240 },
  leads: { exportRows: 5000, notesPerLead: 100 },
  placeReviews: { leastForAverage: 5, perPersonMonth: 5, perBrowser: 2 },
  similarHomes: 6,
  mapPoints: 200,
  searchMost: 1000,
  placeRows: 10,
  browsersPerAccount: 10,
  partnerAnswerDays: 2,
  sending: { atOnce: 10, retryMinutes: [1, 4, 16, 64] },
  upload: {
    photo: { count: 50, bytes: 25 * 2 ** 20 },
    floor_plan: { count: 10, bytes: 25 * 2 ** 20 },
    photo_360: { count: 30, bytes: 50 * 2 ** 20 },
    video: { count: 5, bytes: 2 ** 30 },
    video_360: { count: 5, bytes: 2 ** 30 },
    model_3d: { count: 3, bytes: 200 * 2 ** 20 },
    scan_3d: { count: 3, bytes: 100 * 2 ** 20 },
    hosted_tour: { count: 5, bytes: 0 },
    document: { count: 30, bytes: 20 * 2 ** 20 },
  },
} as const;

export const LAND = new Set(["plot", "farmland"]);
export const UNITS = new Set(["flat", "commercial_unit"]);
/** Photos that left the site but may be evidence. Their files wait in the held folder. */
export const KEPT_FILES = ["removed_by_order", "kept_aside"];

/** Text messages for the whole site in one day. The owner sets the sum they can pay. */
export const smsPerDay = Number(process.env.SMS_PER_DAY || 1000);
/** Maps opened on the whole site in one month, which the supplier bills. After that pages show the list only. */
export const mapsPerMonth = Number(process.env.MAPS_PER_MONTH || 50_000);

/**
 * New behaviour that can be turned off without a release: SWITCHES="exactPin=off,autoRestrict=off".
 * Each one keeps the old way for one release.
 */
export const switches = {
  autoRestrict: true,
  /** A staff decision counts only while the facts it was based on are the same. */
  checkFingerprints: true,
  wordsCaste: true,
  wordsReligion: true,
  wordsRegion: true,
  wordsFood: true,
  wordsMarital: true,
  /** Off for real people until the lawyer has answered on masked cards. */
  maskedAadhaar: process.env.NODE_ENV !== "production",
  ownSchedules: true,
  calls: true,
  exactPin: true,
  strictPdf: true,
  /** Off by decision of the owner: pictures and videos are public at once, and reports are what stops a bad one. */
  pictureCheck: false,
  /** Sends every new picture to a person first. */
  peopleLookFirst: false,
  publishedOrder: true,
  /** Off: the search reads the offers themselves, as before the prepared rows. */
  searchRows: true,
  /** Off: every visit to a public page asks the API. */
  publicPages: true,
  jobAvailability: true,
  jobAlerts: true,
  jobSignals: true,
  jobPrices: true,
  jobTrustReport: true,
  projects: true,
  organisations: true,
  bulkImport: true,
  leads: true,
  placeReviews: true,
  similarHomes: true,
  recentlySeen: true,
  jobPriceNotices: true,
  convertMedia: true,
  scans: true,
  partners: true,
  figures: true,
  linkedAccounts: true,
  /** These wait for a supplier with a contract. The adapters are tried against an invented one only. */
  identitySupplier: false,
  registers: false,
  landRecords: false,
  registeredPrices: false,
  travelTime: false,
  payments: false,
  phoneCalls: false,
};
for (const part of (process.env.SWITCHES ?? "").split(",").filter((text) => text.trim())) {
  const [name = "", value] = part.split("=").map((text) => text.trim());
  if (!Object.hasOwn(switches, name) || (value !== "on" && value !== "off")) {
    throw new Error(`SWITCHES: "${part.trim()}" is not a known name with on or off`);
  }
  switches[name as keyof typeof switches] = value === "on";
}

/** Search filters that are not offered and not applied: FILTERS_OFF="facing,age". */
export const filtersOff = new Set((process.env.FILTERS_OFF ?? "").split(",").map((name) => name.trim()));

/** Tables that old rows are really deleted from, or "all". For the others the worker only counts them. */
export const deleteFrom = (process.env.DELETE_FROM ?? (process.env.NODE_ENV === "production" ? "" : "all"))
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

/** The version of the privacy notice. A person who saw an earlier one is asked again after sign-in. */
export const NOTICE_VERSION = "2026-12-draft";

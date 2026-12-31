/** First guesses to tune during the pilot. Laws are not here: they are in the state rule sets. */
export const settings = {
  /** What an advertiser pays for one person who saw the advert, on one day. */
  adverts: { viewPaise: 10 },
  /** Adverts of local businesses: price of a view and of a click, how many on a page, and when a website is looked at again. */
  localAdverts: {
    viewPaise: 10,
    clickPaise: 300,
    shown: 5,
    mostAreas: 10,
    mostKm: 50,
    websiteDays: 30,
    videoSeconds: 30,
    videoBytes: 60 * 2 ** 20,
  },
  /**
   * Places of listings: days of a period, days a listing stays without a payment, days between the notice and the start,
   * hours in which a payment goes back in full, changes to another listing in a period, the least days of a new place
   * that ends with the others, days before the end on which the seller hears of it, how many sponsored and how many
   * suggested ones stand above the results, how many of one kind are sold in a city, and days of a pick by an
   * administrator who names none.
   */
  fees: {
    days: 30,
    graceDays: 3,
    noticeDays: 30,
    refundHours: 48,
    moves: 2,
    shortestDays: 10,
    remindDays: [10, 3, 1],
    lowestPaise: 100_00,
    taxPercent: 18,
    top: 3,
    sponsoredMost: 15,
    pickDays: 30,
  },
  /** Our own state decides between one tax and two halves. The percent for adverts needs the word of an accountant. */
  tax: { homeState: "CG", advertPercent: 18 },
  /** The version of the text a seller agrees to before the exact place is public. */
  publicPlaceText: "1",
  /** Its words. A version that anyone agreed to stays here, so that it can be shown later. */
  publicPlaceWords: {
    "1": {
      en: "Yes, show the exact place to everybody while the offer is public. Flat numbers stay private.",
      hi: "हाँ, प्रस्ताव के सार्वजनिक रहने तक ठीक जगह सबको दिखाएँ। फ़्लैट नंबर निजी रहते हैं।",
    },
  },
  pinReviewKm: 1,
  pinRefuseKm: 10,
  matchMetres: { land: 200, building: 50 },
  matchArea: 0.1,
  sameMetres: 150,
  boundaryAreaDifference: 0.25,
  photosNeeded: { land: 1, building: 3 },
  /** `near` is for plots side by side, which are larger than those cut from one survey number. */
  smallPlots: { count: 5, sqft: 2178, days: 365, near: { metres: 300, sqft: 5000 } },
  /** A registration is looked at again after so many days. */
  registrationDays: 90,
  reconfirmDays: 14,
  expireAfterPausedDays: 30,
  newAccountHours: 24,
  newAccountConversations: 10,
  conversationsPerDay: 50,
  messagesPerMinute: 30,
  /** Messages kept back within `days`: from `look` on a person sees them, and `confirmed` make a case about the sender. */
  held: { days: 30, look: 3, confirmed: 3 },
  complaint: { acknowledgeHours: 48, resolveDays: 7, urgentHours: 2, takedownHours: 36, escalateAt: 0.75 },
  /** Calls to owners, in India time, and what one person may ask in a day. */
  care: { fromHour: 9, toHour: 20, daysAhead: 7, perDay: 5, messagesPerDay: 30 },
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
  codes: { perRequester: 5, perNumberDay: 10, perAddress: 60, newPerAddress: 20, wrongPerDay: 30 },
  /** Text messages with a code for the whole site in one day, counted apart from the notices. */
  sms: { codesPerDay: Number(process.env.SMS_CODES_PER_DAY || 3000) },
  approvalDays: 30,
  documents: { drawSeconds: 20, drawAtOnce: 2 },
  /** Zero bits a browser must find. Each more doubles the work. 16 take a phone a few seconds. */
  smallTask: { bits: 16, mostBits: 22, minutes: 10 },
  checkMonths: { identity: 24, business: 12, live_video: 12, site_visit: 12 },
  checkReminderDays: 30,
  pauseAfterAskHours: 48,
  ownerRequests: { perDay: 3, endDays: 30 },
  /**
   * Capture on the spot: how long a link works, how near the pin, how many photos, for how long the files stay after
   * they were sent, and after how many approved listings one in `sample` is asked for.
   */
  capture: {
    hours: 24,
    metres: 250,
    photos: 3,
    mostPhotos: 10,
    seconds: 20,
    days: 90,
    freeAfter: 3,
    sample: 20,
    linksPerDay: 10,
  },
  /** One in `sample` listings of verified sellers is looked at when it is live already. */
  approval: { pricePercent: 20, newContactDays: 14, sample: 20 },
  /** When both sides of a visit are asked whether a deal was made. */
  dealAskDays: 14,
  /** An owner's yes to a broker: its length, when it can be asked for again, and the range around the price. */
  consent: { days: 183, renewDays: 30, percent: 10, pricesPerDay: 5 },
  saleAnswerDays: 7,
  /** After a sale that fell through, a reviewer may let the old paper count again. */
  saleUndoDays: 30,
  /** So many sales that the owner denied make a case for a reviewer. */
  falseSales: 3,
  /**
   * Areas learned from typed names: so many different sellers make one, names within `joinKm` are one area, and a name
   * further than `farKm` from its area goes to a reviewer.
   */
  areas: { sellers: 3, joinKm: 2, farKm: 3, leastKm: 0.5, mostKm: 5 },
  /** Days that sentences the search did not understand are kept. */
  searchMissDays: 90,
  visits: { objectHours: 72, proposalsPerDay: 10, doorNumberDays: 30 },
  /** Metres between the phone of the staff member and the pin. */
  siteVisitMetres: { land: 200, building: 50 },
  chatCloseDays: 90,
  /**
   * How much each thing in common says that two accounts are one person. One thing alone is never enough,
   * apart from the same identity. A family shares a phone, and an office an address.
   */
  linked: {
    weights: { identity: 70, paper: 40, picture: 25, text: 20, contact: 20, device: 20 },
    raise: 40,
    /** An address of a mobile network has many people behind it. */
    mostOnDevice: 10,
    /** A text that so many sellers use is copied from somewhere. Of one text no more offers than this are looked at. */
    text: { sellers: 50, offers: 5000 },
    /** The same for a picture, such as the plan or the brochure of a builder. */
    picture: { sellers: 50, offers: 5000 },
  },
  /** A copy further behind than this is not read. A change is read from the main database for longer. */
  readCopy: { behindSeconds: 5, ownChangeSeconds: 20 },
  /** Each call costs money, so one person and all together have a limit for the day. */
  phoneCalls: { mostSeconds: 900, perPerson: 10, perDay: 300 },
  calls: { signSeconds: 15, silentSeconds: 45, keepSignalsSeconds: 30, relayMinutes: 10 },
  deletionCancelDays: 7,
  contactStopHours: 72,
  contactStop: { tellTries: 24 },
  restriction: { warnings: 3, reviewHours: 48 },
  storage: { bytes: 3 * 2 ** 30, checkedBytes: 10 * 2 ** 30, perDay: 2 ** 30 },

  freeDiskShare: 0.15,
  hiddenFileDays: 30,
  unusedFileDays: 7,
  /** Photos and videos after a sale or a removal. One small photo stays with the listing for its year. */
  soldFileDays: 90,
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
    video: { count: 5, bytes: 300 * 2 ** 20 },
    video_360: { count: 5, bytes: 300 * 2 ** 20 },
    model_3d: { count: 3, bytes: 200 * 2 ** 20 },
    scan_3d: { count: 3, bytes: 100 * 2 ** 20 },
    hosted_tour: { count: 5, bytes: 0 },
    document: { count: 30, bytes: 20 * 2 ** 20 },
  },
} as const;

export const LAND = new Set(["plot", "farmland"]);
export const UNITS = new Set(["flat", "commercial_unit"]);
/** Types that must name their bedrooms. A studio has 0. */
export const HOMES = new Set(["flat", "home"]);
/** Photos that left the site but may be evidence. Their files wait in the held folder. */
export const KEPT_FILES = ["removed_by_order", "kept_aside"];
/** Every reason for which the files of a rejected picture lie in `held/`, also what a case keeps of a deleted account. */
export const HELD_FILES = [...KEPT_FILES, "account_deleted"];

/** Text messages with notices for the whole site in one day. The owner sets the sum they can pay. */
export const smsPerDay = Number(process.env.SMS_PER_DAY || 1000);
/** Maps opened on the whole site in one month, which the supplier bills. After that pages show the list only. */
export const mapsPerMonth = Number(process.env.MAPS_PER_MONTH || 50_000);

/** What somebody may want to close in an emergency, or open for a supplier: SWITCHES="exactPin=off,calls=off". */
export const switches = {
  wordsCaste: true,
  wordsReligion: true,
  wordsRegion: true,
  wordsFood: true,
  wordsMarital: true,
  /** Off for real people until the lawyer has answered on masked cards. */
  maskedAadhaar: process.env.NODE_ENV !== "production",
  calls: true,
  exactPin: true,
  /**
   * A paying guest house may say that it is for women or for men, and people can filter by that. The owner of
   * the site chose this. The lawyer has yet to confirm it. Off, the form does not ask and the server refuses the fact.
   */
  pgForWhom: true,
  /** The first listings of a seller, and every plot, need photos and a video made on the spot. Staff can always ask. */
  capture: process.env.NODE_ENV !== "test",
  /** Chat messages with contacts, or that lead to a deal outside the site, are not delivered. */
  holdMessages: true,
  /** A language model reads what the fixed rules let through. It needs MESSAGE_MODEL_KEY. */
  messageModel: false,
  /** A person approves each listing of a seller who is not verified yet. Tests turn it on where they are about it. */
  approval: process.env.NODE_ENV !== "test",
  /** Off by decision of the owner: pictures and videos are public at once, and reports are what stops a bad one. */
  pictureCheck: false,
  /** Sends every new picture to a person first. */
  peopleLookFirst: false,

  /** Off: every visit to a public page asks the API. */
  publicPages: true,
  jobAvailability: true,
  jobAlerts: true,
  jobSignals: true,
  jobPrices: true,
  jobTrustReport: true,
  bulkImport: true,
  jobPriceNotices: true,
  convertMedia: true,
  scans: true,
  partners: true,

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
if (!switches.pgForWhom) filtersOff.add("forWhom");

/** Tables that old rows are really deleted from, "all" or "none". For the others the worker only counts them. */
export const deleteFrom = (process.env.DELETE_FROM ?? (process.env.NODE_ENV === "production" ? "" : "all"))
  .split(",")
  .map((name) => name.trim())
  .filter((name) => name && name !== "none");

/** The version of the privacy notice. A person who saw an earlier one is asked again after sign-in. */
export const NOTICE_VERSION = "2026-12-draft";

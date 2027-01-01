import { day } from "./format";
// What every page loads takes these from there, and not all the names below with them.
import { pick } from "./pick";
import type { Language } from "./site";

export { type Pick, pick } from "./pick";

import { label, type Pair, TYPES, typeName } from "./names";

export { label, type Pair, photoLabel, TYPES, typeName } from "./names";
export const fileKind = label({
  photo: ["Photo", "फ़ोटो"],
  video: ["Video", "वीडियो"],
  photo_360: ["360 view", "360 व्यू"],
  video_360: ["360 video", "360 वीडियो"],
  model_3d: ["3D model", "3D मॉडल"],
  scan_3d: ["3D scan", "3D स्कैन"],
  floor_plan: ["Floor plan", "फ़्लोर प्लान"],
  hosted_tour: ["Virtual tour", "वर्चुअल टूर"],
});

/** Every type with its name, for a list to choose from. */
export const typeChoices = (lang: Language) => Object.keys(TYPES).map((type) => [type, typeName(lang, type)] as const);

export const ROLES = {
  owner: ["Owner", "मालिक"],
  representative: ["Owner’s representative", "मालिक का प्रतिनिधि"],
  broker: ["Broker", "ब्रोकर"],
  builder: ["Builder", "बिल्डर"],
} as const satisfies Record<string, Pair>;
export const roleName = label(ROLES);
/** Who runs a PG without owning the house. The paper is a lease, not a power of attorney. */
export const roleFor = (lang: Language, role: string, type: string) =>
  type === "pg" && role === "representative" ? pick(lang)("Operator", "संचालक") : roleName(lang, role);

/** A kind of room by how many share it. */
export const roomName = (lang: Language, sharing: number) =>
  sharing === 1
    ? pick(lang)("Single room", "एक व्यक्ति का कमरा")
    : pick(lang)(`${sharing} people in a room`, `एक कमरे में ${sharing} लोग`);

export const statusName = label({
  draft: ["Draft", "ड्राफ़्ट"],
  checking: ["Being checked", "जाँच चल रही है"],
  live: ["Public", "सबको दिख रहा है"],
  paused: ["Paused", "रुका हुआ"],
  closed: ["Closed", "बंद"],
  expired: ["Ended", "समाप्त"],
  removed: ["Removed", "हटाया गया"],
  proposed: ["Proposed", "सुझाया गया"],
  confirmed: ["Confirmed", "पक्की"],
  cancelled: ["Cancelled", "रद्द"],
  completed: ["Completed", "पूरी"],
  no_show: ["Missed", "छूटी"],
  pending: ["Waiting", "बाकी"],
  passed: ["Passed", "सही"],
  failed: ["Not passed", "सही नहीं"],
  uploading: ["Uploading", "अपलोड हो रहा है"],
  ready: ["Ready", "तैयार"],
  rejected: ["Not accepted", "स्वीकार नहीं"],
  sold: ["Sold", "बिक गया"],
  let: ["Let", "किराए पर दिया"],
  withdrawn: ["Withdrawn", "वापस लिया"],
  upheld: ["Agreed", "शिकायत सही"],
  not_upheld: ["Not agreed", "शिकायत सही नहीं"],
  kept: ["First decision kept", "पहला फ़ैसला कायम"],
  changed: ["Decision changed", "फ़ैसला बदला"],
  decided: ["Decided", "तय हुआ"],
  active: ["Active", "सक्रिय"],
  restricted: ["Restricted", "सीमित"],
  suspended: ["Banned", "रोका गया"],
  running: ["Running", "चल रहा है"],
  ended: ["Ended", "समाप्त"],
  refused: ["Refused", "मना किया"],
  paid: ["Paid", "भुगतान हुआ"],
  refunded: ["Refunded", "वापस किया"],
  leaving: ["Will be deleted", "मिटाया जाएगा"],
  disputed: ["Different answers", "जवाब अलग हैं"],
  revoked: ["Withdrawn", "वापस लिया"],
  hidden: ["Hidden", "छिपाया गया"],
  requested: ["Requested", "अनुरोध किया"],
  accepted: ["Accepted", "स्वीकार"],
  declined: ["Declined", "मना किया"],
  missed: ["Missed", "छूटी"],
  answered: ["Answered", "जवाब मिला"],
  ringing: ["Ringing", "घंटी बज रही है"],
});

export const checkName = label({
  identity: ["Identity", "पहचान"],
  role: ["Registration", "पंजीकरण"],
  authority: ["Right to offer", "बेचने या देने का अधिकार"],
  location: ["Place on the map", "नक्शे पर जगह"],
  duplicate: ["Not listed twice", "दो बार सूची में नहीं"],
  media: ["Photos", "फ़ोटो"],
  words: ["Wording", "विवरण"],
  tribal_land: ["Tribal land rules", "आदिवासी ज़मीन के नियम"],
  ownership: ["Answers about ownership", "मालिकाना के जवाब"],
  rera: ["RERA", "रेरा"],
  live_video: ["Live video of the land", "ज़मीन का लाइव वीडियो"],
  site_visit: ["Visit by our staff", "हमारे कर्मचारी की विज़िट"],
  capture: ["Photos made on the spot", "मौके पर खींची गई फ़ोटो"],
  dispute: ["Ownership question", "मालिकाना सवाल"],
  approval: ["Look at the whole listing", "पूरे प्रस्ताव की जाँच"],
  rera_agent: ["Broker’s RERA registration", "ब्रोकर का रेरा पंजीकरण"],
  rera_project: ["Project’s RERA registration", "प्रोजेक्ट का रेरा पंजीकरण"],
  business: ["Business registration", "कारोबार का पंजीकरण"],
  title: ["Ownership papers", "मालिकाना कागज़"],
  owner_consent: ["Owner’s consent", "मालिक की सहमति"],
  signed_consent: ["Letter signed by the owner", "मालिक के दस्तख़त वाला पत्र"],
  power_of_attorney: ["Power of attorney", "मुख्तारनामा"],
  lease: ["Lease that allows it", "इसकी अनुमति वाली लीज़"],
});

/** The questions to a seller, as a buyer and a reviewer read them. */
export const ownershipName = label({
  allAgree: ["All owners agree to the sale", "सभी मालिक बिक्री से सहमत हैं"],
  ownerDied: ["An owner on the papers has died", "कागज़ों में दर्ज किसी मालिक की मृत्यु हो चुकी है"],
  loan: ["A loan is open on it", "इस पर कर्ज़ बाकी है"],
  courtCase: ["A court case or dispute is open", "कोई मुकदमा या विवाद चल रहा है"],
});
export const answerName = label({ yes: ["Yes", "हाँ"], no: ["No", "नहीं"], unknown: ["Not known", "पता नहीं"] });

/** What a check cannot prove. Shown beside every badge. */
export const checkLimit = label({
  identity: ["Does not prove that they own the property.", "इससे यह साबित नहीं होता कि संपत्ति उन्हीं की है।"],
  rera_agent: ["Does not prove that the owner agreed.", "इससे मालिक की सहमति साबित नहीं होती।"],
  rera_project: ["Does not prove that work will finish on time.", "इससे समय पर काम पूरा होना साबित नहीं होता।"],
  business: ["Does not prove the quality of their work.", "इससे काम की गुणवत्ता साबित नहीं होती।"],
  title: ["Does not prove that nobody else has a claim.", "इससे यह साबित नहीं होता कि किसी और का दावा नहीं है।"],
  owner_consent: ["The owner can withdraw it at any time.", "मालिक इसे कभी भी वापस ले सकता है।"],
  signed_consent: [
    "Our staff read the letter and did not speak with the owner. Meet the owner before you pay.",
    "हमारे कर्मचारियों ने पत्र पढ़ा है, मालिक से बात नहीं की। पैसे देने से पहले मालिक से मिलें।",
  ],
  power_of_attorney: ["Ask to see the original before you pay.", "पैसे देने से पहले मूल कागज़ देखें।"],
  lease: ["Does not prove that the rent to the owner is paid.", "इससे मालिक को किराया मिलना साबित नहीं होता।"],
  live_video: ["Does not prove the legal boundary.", "इससे कानूनी सीमा साबित नहीं होती।"],
  site_visit: ["Shows what was there on that day, not who owns it.", "यह उस दिन की स्थिति बताता है, मालिक नहीं।"],
});

export const reasonText = label({
  not_needed: ["Not needed here", "यहाँ ज़रूरी नहीं"],
  switched_off: ["Not asked now", "अभी नहीं पूछा जाता"],
  not_started: ["You need to start this", "इसे आपको शुरू करना है"],
  with_reviewer: ["With a reviewer", "जाँचकर्ता के पास"],
  ended: ["The old check has ended. Send a new one", "पुरानी जाँच समाप्त हो गई। नई भेजें"],
  far_from_place: ["The pin is outside the chosen place. A reviewer will look", "निशान चुनी जगह से बाहर है। जाँचकर्ता देखेगा"],
  area_differs: ["The drawn boundary and the stated area differ", "बनाई गई सीमा और लिखा क्षेत्रफल अलग हैं"],
  possible_duplicate: [
    "A reviewer is comparing it with a nearby property",
    "जाँचकर्ता इसकी तुलना पास की संपत्ति से कर रहा है",
  ],
  processing: ["Photos are being prepared", "फ़ोटो तैयार हो रही हैं"],
  full: ["No bed is free. Change the rooms below to show it again", "कोई बेड खाली नहीं है। फिर दिखाने के लिए नीचे कमरे बदलें"],
  more_photos: ["Add more photos", "और फ़ोटो जोड़ें"],
  copied_photo: ["One photo also appears on another property", "एक फ़ोटो दूसरी संपत्ति पर भी है"],
  contact_details: ["Remove phone numbers, emails and links from the text", "विवरण से फ़ोन नंबर, ईमेल और लिंक हटाएँ"],
  group_preference: ["Remove any preference by religion, caste or region", "धर्म, जाति या क्षेत्र की कोई भी शर्त हटाएँ"],
  tribal_land: ["A reviewer checks every property like this", "ऐसी हर संपत्ति को जाँचकर्ता देखता है"],
  check_number: ["A reviewer is checking the number", "जाँचकर्ता नंबर देख रहा है"],
  check_reason: ["A reviewer is checking why no number is needed", "जाँचकर्ता देख रहा है कि नंबर क्यों ज़रूरी नहीं"],
  ownership_needed: ["Answer the four questions about ownership", "मालिकाना हक के चार सवालों के जवाब दें"],
  ownership_answers: ["A reviewer looks at your answers about ownership", "जाँचकर्ता मालिकाना हक के आपके जवाब देखेगा"],
  public_before: ["Public from before this was asked", "यह सवाल आने से पहले से सार्वजनिक"],
  many_small_plots: ["Many small plots side by side need a RERA check", "पास-पास के कई छोटे प्लॉट के लिए रेरा जाँच ज़रूरी है"],
  live_video: ["The video check did not pass. Book another", "वीडियो जाँच सही नहीं रही। फिर समय लें"],
  ownership_question: ["Another person also claims to own it", "एक और व्यक्ति मालिक होने का दावा करता है"],
  owner_agreed: ["The owner agreed. A reviewer confirms who the owner is", "मालिक मान गया। जाँचकर्ता मालिक की पुष्टि करेगा"],
  owner_refused: ["The owner said no", "मालिक ने मना किया"],
  property_sold: [
    "The property was sold, so this paper no longer counts",
    "संपत्ति बिक चुकी है, इसलिए यह कागज़ अब मान्य नहीं है",
  ],
  sale_undone: ["The seller says that the sale fell through", "विक्रेता कहता है कि बिक्री पूरी नहीं हुई"],
  capture_needed: [
    "Make photos and a short video at the property. The link is on this page",
    "संपत्ति पर फ़ोटो और छोटा वीडियो बनाएँ। लिंक इसी पेज पर है",
  ],
  capture_far: [
    "The photos were not made near the pin. A reviewer looks at them",
    "फ़ोटो निशान के पास नहीं खींची गई। जाँचकर्ता उन्हें देखेगा",
  ],
  capture_answer: ["Confirm on this page that the property is yours", "इसी पेज पर पुष्टि करें कि संपत्ति आपकी है"],
  to_approve: [
    "Our staff look at the whole listing before it is public",
    "सबको दिखने से पहले हमारे कर्मचारी पूरा प्रस्ताव देखते हैं",
  ],
  after_checks: ["It follows when the other checks have passed", "बाकी जाँचें सही होने के बाद यह होगी"],
  verified_seller: ["Not needed for a verified seller", "सत्यापित विक्रेता के लिए ज़रूरी नहीं"],
  sampled: ["One in twenty listings of verified sellers", "सत्यापित विक्रेताओं के बीस में से एक प्रस्ताव"],
  trust_lost: ["The seller lost the mark of a verified seller", "विक्रेता का सत्यापित निशान हट गया"],
  deal_disputed: [
    "A buyer says that they took this property. Our staff ask both of you",
    "एक खरीदार कहता है कि यह संपत्ति उसने ली है। हमारे कर्मचारी दोनों से पूछेंगे",
  ],
  owner_objects: [
    "The owner says that you may no longer offer it. Our staff check the power of attorney",
    "मालिक कहता है कि आप इसे अब नहीं दिखा सकते। हमारे कर्मचारी मुख्तारनामा जाँच रहे हैं",
  ],
  owner_withdrew: ["The owner withdrew consent", "मालिक ने सहमति वापस ली"],
  unpaid: ["The checks are done. It is shown once its place is paid", "जाँच पूरी हो गई। जगह का भुगतान होते ही दिखेगा"],
  not_confirmed: ["Availability was not confirmed", "उपलब्धता की पुष्टि नहीं हुई"],
  not_a_picture: ["Not a JPEG, PNG, WebP or HEIC picture", "यह JPEG, PNG, WebP या HEIC तस्वीर नहीं है"],
  too_small: ["The picture is too small", "तस्वीर बहुत छोटी है"],
  damaged: ["The file is damaged", "फ़ाइल खराब है"],
  not_a_panorama: ["A 360 photo is twice as wide as it is high", "360 फ़ोटो की चौड़ाई ऊँचाई से दोगुनी होती है"],
  contact_in_file: [
    "A phone number, email or link can be read in the file. Cover it and send the file again",
    "फ़ाइल में फ़ोन नंबर, ईमेल या लिंक दिख रहा है। उसे ढककर फिर भेजें",
  ],
  code_in_file: [
    "The file shows a QR code. Cover it and send the file again",
    "फ़ाइल में QR कोड दिख रहा है। उसे ढककर फिर भेजें",
  ],
  contact_in_picture: ["A phone number or link can be read in the picture", "तस्वीर में फ़ोन नंबर या लिंक दिख रहा है"],
  not_a_video: ["Not an MP4, MOV or WebM video", "यह MP4, MOV या WebM वीडियो नहीं है"],
  extra_data_track: [
    "The video holds a flight or position track. Export it without GPS data",
    "वीडियो में उड़ान या स्थान का डेटा है। इसे GPS डेटा के बिना निकालें",
  ],
  not_a_model: ["Not a GLB model", "यह GLB मॉडल नहीं है"],
  not_a_scan: ["Not a scan in PLY, SPZ or SPLAT form", "यह PLY, SPZ या SPLAT स्कैन नहीं है"],
  model_packed: [
    "The model is compressed in a way that this site cannot open. Export it without Draco, Meshopt or KTX2.",
    "मॉडल ऐसे कंप्रेस किया गया है कि यह साइट उसे खोल नहीं सकती। इसे Draco, Meshopt या KTX2 के बिना एक्सपोर्ट करें।",
  ],
  scan_is_a_model: ["This is a 3D model. Send it as one.", "यह 3D मॉडल है। इसे उसी रूप में भेजें।"],
  outside_files: ["The model loads files from other addresses", "मॉडल दूसरी जगह से फ़ाइलें लेता है"],
  wrong_type: ["Send a PDF, JPEG, PNG or WebP file", "PDF, JPEG, PNG या WebP फ़ाइल भेजें"],
  malware: ["The virus scan found something harmful in this file", "वायरस जाँच में इस फ़ाइल में कुछ हानिकारक मिला"],
  removed_by_order: ["Removed after a legal order", "कानूनी आदेश के बाद हटाया गया"],
  removed: ["Removed after a legal order", "कानूनी आदेश के बाद हटाया गया"],
  active_content: ["The PDF contains a program or attached files", "PDF में प्रोग्राम या जुड़ी हुई फ़ाइलें हैं"],
  deleted_after_checks: ["Deleted, because it is no longer needed", "हटा दी गई, क्योंकि अब ज़रूरत नहीं"],
  merged: ["Joined with your other offer", "आपके दूसरे प्रस्ताव में मिला दिया गया"],
  facts_changed: ["Something changed, so a reviewer looks again", "कुछ बदला है, इसलिए जाँचकर्ता फिर देखेगा"],
  site_visit: ["Our staff must visit the land", "हमारे कर्मचारी को ज़मीन देखनी है"],
  visit_failed: ["The staff visit did not pass", "कर्मचारी की विज़िट सही नहीं रही"],
  only_edited_photos: ["Add at least one photo without editing", "कम से कम एक बिना एडिट की फ़ोटो जोड़ें"],
  dispute_lost: [
    "The ownership question was decided against this offer",
    "मालिकाना हक के सवाल का फ़ैसला इस प्रस्ताव के विरुद्ध हुआ",
  ],
  rival_claim: [
    "Another claim was made. Nothing changes until it is proved",
    "एक और दावा हुआ है। साबित होने तक कुछ नहीं बदलेगा",
  ],
  state_closed: ["We are not open in this state now", "इस राज्य में सेवा अभी बंद है"],
  owner_title_needed: ["The owner's own papers must pass first", "पहले मालिक के अपने कागज़ सही होने चाहिए"],
  wrong_paper: ["This paper does not fit your role", "यह कागज़ आपकी भूमिका से मेल नहीं खाता"],
  public_place: ["You have not agreed to show the exact place", "आपने सही जगह दिखाने की सहमति नहीं दी है"],
  caste_preference: ["Remove any preference by caste", "जाति की कोई भी शर्त हटाएँ"],
  religion_preference: ["Remove any preference by religion", "धर्म की कोई भी शर्त हटाएँ"],
  region_preference: ["Remove any preference by region or language", "क्षेत्र या भाषा की कोई भी शर्त हटाएँ"],
  title_promise: [
    "Leave this out. Buyers see our checks and their dates on the page.",
    "इसे हटा दें। खरीदार पेज पर हमारी जाँच और उनकी तारीखें देखते हैं।",
  ],
  food_preference: ["Remove any condition about food", "खान-पान की कोई भी शर्त हटाएँ"],
  marital_preference: ["Remove any condition about marriage", "शादी से जुड़ी कोई भी शर्त हटाएँ"],
  identity_number: [
    "The file shows a full Aadhaar number, so it was deleted. Send a voter card, PAN card, driving licence or passport",
    "फ़ाइल में पूरा आधार नंबर था, इसलिए हटा दी गई। वोटर कार्ड, पैन कार्ड, ड्राइविंग लाइसेंस या पासपोर्ट भेजें",
  ],
  masked_not_open: [
    "We do not accept Aadhaar cards yet. Send a voter card, PAN card, driving licence or passport",
    "हम अभी आधार कार्ड स्वीकार नहीं करते। वोटर कार्ड, पैन कार्ड, ड्राइविंग लाइसेंस या पासपोर्ट भेजें",
  ],
  unreadable: ["The file cannot be read. Send it again", "फ़ाइल पढ़ी नहीं जा सकी। फिर भेजें"],
  locked_file: ["The PDF is locked with a password", "PDF पासवर्ड से बंद है"],
  too_many_pages: ["The PDF has too many pages", "PDF में बहुत अधिक पेज हैं"],
  too_long_video: ["The video is too long", "वीडियो बहुत लंबा है"],
  too_long_advert: [
    "The video of an advert can be 30 seconds long at most",
    "विज्ञापन का वीडियो ज़्यादा से ज़्यादा 30 सेकंड का हो सकता है",
  ],
  looked_at: ["A person looks at it before it is public", "सबको दिखने से पहले एक व्यक्ति इसे देखता है"],
  not_suitable: ["The picture does not fit a property listing", "यह तस्वीर संपत्ति की सूची के लायक नहीं है"],
  hidden_by_staff: ["Hidden by our staff", "हमारे कर्मचारी ने छिपाया"],
  replaced: ["Replaced by a newer file", "नई फ़ाइल से बदला गया"],
});

export const missingText = label({
  public_place: ["Your yes to show the exact place", "सही जगह दिखाने की आपकी सहमति"],
  site_visit: ["Visit by our staff", "हमारे कर्मचारी की विज़िट"],
  live_video: ["Live video of the land", "ज़मीन का लाइव वीडियो"],
  boundary: ["Boundary of the land", "ज़मीन की सीमा"],
  price: ["Price", "कीमत"],
  brokerage: ["Brokerage, or 0", "ब्रोकरेज, या 0"],
  rooms: ["Rooms, with a free bed", "कमरे, जिनमें बेड खाली हो"],
  deposit: ["Deposit", "जमा राशि"],
  maintenance: ["Maintenance", "रखरखाव"],
  available_from: ["Available from", "कब से उपलब्ध"],
  notice_period: ["Notice period", "नोटिस की अवधि"],
  tribal_land: ["Answer about tribal ownership", "आदिवासी मालिकाना हक का जवाब"],
  ownership: ["Answers about ownership", "मालिकाना के जवाब"],
  bedrooms: ["Number of bedrooms", "बेडरूम की संख्या"],
  photos: ["Photos", "फ़ोटो"],
  authority: ["Right to offer", "बेचने या देने का अधिकार"],
  identity: ["Identity check", "पहचान की जाँच"],
});

export const WARNINGS = label({
  file: [
    "Papers and pictures can be forged. Never scan a QR code from one. Have a lawyer check papers before you pay.",
    "कागज़ और तस्वीरें नकली हो सकती हैं। उनका QR कोड कभी स्कैन न करें। पैसे देने से पहले वकील से कागज़ जँचवाएँ।",
  ],
  fee_before_visit: [
    "Do not pay before you visit. Real sellers do not need a gate pass, visit fee or token.",
    "देखने से पहले पैसे न दें। असली विक्रेता को गेट पास, विज़िट फ़ीस या टोकन नहीं चाहिए।",
  ],
  one_time_code: [
    "Never share a one-time code. We will never ask for it, and nor will a real seller.",
    "ओटीपी कभी किसी को न बताएँ। न हम माँगते हैं, न असली विक्रेता।",
  ],
  qr_payment: [
    "Scanning a QR code or entering a UPI PIN sends money. It never receives it.",
    "QR स्कैन करने या UPI पिन डालने से पैसे जाते हैं, आते नहीं।",
  ],
  leaving_site: [
    "This message leads away from the site, where we cannot help if something goes wrong.",
    "यह संदेश आपको साइट से बाहर ले जाता है, जहाँ गड़बड़ होने पर हम मदद नहीं कर सकते।",
  ],
});

export const CATEGORIES = {
  fake_listing: ["The property is not real", "संपत्ति असली नहीं है"],
  false_photo: ["The photo is of another place or false", "फ़ोटो किसी और जगह की या झूठी है"],
  already_sold: ["Already sold or let", "पहले ही बिक चुकी या किराए पर है"],
  wrong_details: ["Wrong price, place or details", "कीमत, जगह या जानकारी गलत है"],
  fraud: ["Asked for money or a code", "पैसे या कोड माँगा गया"],
  harassment: ["Threats or harassment", "धमकी या परेशान करना"],
  discrimination: ["Refused by religion, caste or region", "धर्म, जाति या क्षेत्र के कारण मना किया"],
  impersonation: ["Someone pretends to be another person", "कोई किसी और का रूप ले रहा है"],
  intimate_content: ["Private or sexual pictures", "निजी या अश्लील तस्वीरें"],
  under_age: ["The account of a person under 18", "18 साल से कम उम्र के व्यक्ति का खाता"],
  copied_media: ["Copied photos or videos", "चुराई हुई फ़ोटो या वीडियो"],
  illegal_content: ["Something else unlawful", "कोई और गैरकानूनी बात"],
  privacy: ["My personal information", "मेरी निजी जानकारी"],
  service: ["A problem with this site", "इस साइट की समस्या"],
  other: ["Something else", "कुछ और"],
} as const satisfies Record<string, Pair>;
export const categoryName = label({
  ...CATEGORIES,
  removal: ["Removed offer", "हटाया गया प्रस्ताव"],
  decision: ["Decision of our team", "हमारी टीम का फ़ैसला"],
});

/** Reasons staff choose from. The person concerned sees the same text. */
export const STAFF_REASONS = {
  not_real: ["The property is not real", "संपत्ति असली नहीं है"],
  wrong_facts: ["The details are wrong", "जानकारी गलत है"],
  no_right: ["No right to offer it", "इसे देने का अधिकार नहीं"],
  copied: ["Copied photos or text", "चुराई हुई फ़ोटो या विवरण"],
  fraud: ["Attempted fraud", "धोखाधड़ी की कोशिश"],
  harassment: ["Threats or harassment", "धमकी या परेशान करना"],
  discrimination: ["Refuses people by group", "समूह देखकर मना करता है"],
  private_details: ["Shows private details", "निजी जानकारी दिखाता है"],
  unsuitable: ["Not suitable for the public", "सबको दिखाने लायक नहीं"],
  legal_order: ["Order of a court or authority", "अदालत या प्राधिकरण का आदेश"],
  payment_requests: ["Repeated requests for money", "बार-बार पैसे माँगना"],
  asked_by_person: ["The person asked for it", "व्यक्ति ने खुद कहा"],
  mistake: ["An earlier decision was a mistake", "पहला फ़ैसला गलत था"],
  other: ["Another reason", "कोई और कारण"],
} as const satisfies Record<string, Pair>;
export const staffReason = label(STAFF_REASONS);

/** Why an account is restricted or banned: a code, or the words staff wrote. */
export const restrictionReason = label({
  ...STAFF_REASONS,
  payment_requests: [
    "Several of your messages asked for money in a way we warn about.",
    "आपके कई संदेशों में उस तरह पैसे माँगे गए, जिससे हम सावधान करते हैं।",
  ],
  under_age: ["We were told that you are under 18.", "हमें बताया गया कि आपकी उम्र 18 साल से कम है।"],
  other: ["Our team made this decision.", "यह फ़ैसला हमारी टीम ने लिया।"],
});

/** What a local business does. */
export const BUSINESS_KINDS = {
  interiors: ["Interiors", "इंटीरियर"],
  painter: ["Painters", "पेंटर"],
  movers: ["Movers", "सामान ले जाने वाले"],
  cleaning: ["Cleaning", "सफ़ाई"],
  pest_control: ["Pest control", "कीट नियंत्रण"],
  electrician: ["Electricians", "बिजली मिस्त्री"],
  plumber: ["Plumbers", "प्लंबर"],
  carpenter: ["Carpenters", "बढ़ई"],
  architect: ["Architects", "आर्किटेक्ट"],
  building_materials: ["Building materials", "निर्माण सामग्री"],
  furniture: ["Furniture", "फ़र्नीचर"],
  appliances: ["Appliances", "घरेलू उपकरण"],
  security: ["Security", "सुरक्षा"],
  garden: ["Gardens", "बागवानी"],
  solar: ["Solar", "सोलर"],
  other: ["Other services", "दूसरी सेवाएँ"],
} as const satisfies Record<string, Pair>;
export const businessKind = label(BUSINESS_KINDS);

/** Why a message was not delivered. */
export const heldFor = label({
  contact: [
    "Not delivered: it holds a phone number, email, link or account elsewhere.",
    "नहीं पहुँचाया गया: इसमें फ़ोन नंबर, ईमेल, लिंक या कहीं और का खाता है।",
  ],
  split_number: [
    "Not delivered: together with your last messages it makes a phone number.",
    "नहीं पहुँचाया गया: आपके पिछले संदेशों के साथ मिलकर यह फ़ोन नंबर बनता है।",
  ],
  unlisted: [
    "Not delivered: it offers a property that is not listed here.",
    "नहीं पहुँचाया गया: इसमें ऐसी संपत्ति की बात है जो यहाँ नहीं डाली गई।",
  ],
  leaving: [
    "Not delivered: it asks to continue outside this site.",
    "नहीं पहुँचाया गया: इसमें साइट से बाहर बात करने को कहा गया है।",
  ],
  model: [
    "Not delivered: it seems to lead to a contact or a deal outside this site.",
    "नहीं पहुँचाया गया: लगता है कि यह साइट से बाहर संपर्क या सौदे की ओर ले जाता है।",
  ],
  unsure: ["Delivered. The program was not sure about it.", "पहुँचा दिया गया। प्रोग्राम को पक्का नहीं था।"],
});

/** What a question to customer care is about. */
export const CARE_TOPICS = {
  listing: ["A listing", "कोई लिस्टिंग"],
  approval: ["Approval and checks", "मंज़ूरी और जाँच"],
  payment: ["A payment", "भुगतान"],
  refund: ["A refund", "पैसे वापसी"],
  sign_in: ["Signing in", "साइन इन"],
  advert: ["Advertising", "विज्ञापन"],
  other: ["Something else", "कुछ और"],
} as const satisfies Record<string, Pair>;
export const careTopic = label(CARE_TOPICS);

export const factName = label({
  landUse: ["Land use", "ज़मीन का उपयोग"],
  diverted: ["Converted from farm use", "डायवर्टेड"],
  partOfKhasra: ["Part of a khasra", "खसरे का हिस्सा"],
  roadWidthFt: ["Road width", "सड़क की चौड़ाई"],
  facing: ["Facing", "दिशा"],
  water: ["Water", "पानी"],
  electricity: ["Electricity", "बिजली"],
  bathrooms: ["Bathrooms", "बाथरूम"],
  floor: ["Floor", "मंज़िल"],
  totalFloors: ["Floors in the building", "इमारत की मंज़िलें"],
  furnishing: ["Furnishing", "फ़र्निशिंग"],
  builtYear: ["Built in", "निर्माण वर्ष"],
  parking: ["Parking places", "पार्किंग"],
  readyBy: ["Promised date", "वादा की गई तारीख"],
  totalUnits: ["Homes in the project", "प्रोजेक्ट में घर"],
  noReraReason: ["Why no RERA number", "रेरा नंबर क्यों नहीं"],
  areaKind: ["The area above is", "ऊपर का क्षेत्रफल है"],
  carpetSqft: ["Carpet area (sq ft)", "कार्पेट क्षेत्रफल (वर्ग फुट)"],
  builtUpSqft: ["Built-up area (sq ft)", "बिल्ट-अप क्षेत्रफल (वर्ग फुट)"],
  floorPlateSqft: ["One whole floor (sq ft)", "एक पूरी मंज़िल (वर्ग फुट)"],
  powerKw: ["Power load (kW)", "बिजली लोड (किलोवाट)"],
  lifts: ["Lifts", "लिफ़्ट"],
  fireApproval: ["Fire department approval", "अग्निशमन विभाग की मंज़ूरी"],
  fitOut: ["Fit-out", "अंदर का काम"],
  formerUse: ["Used before as", "पहले का उपयोग"],
  meals: ["Meals", "खाना"],
  laundry: ["Laundry", "कपड़ों की धुलाई"],
  cleaning: ["Cleaning", "सफ़ाई"],
  internet: ["Internet", "इंटरनेट"],
  closesAt: ["The gate closes at", "गेट बंद होने का समय"],
  forWhom: ["For", "किसके लिए"],
});

export const factValue = label({
  residential: ["Residential", "आवासीय"],
  commercial: ["Commercial", "व्यावसायिक"],
  industrial: ["Industrial", "औद्योगिक"],
  agricultural: ["Agricultural", "कृषि"],
  municipal: ["Municipal", "नगर निगम"],
  borewell: ["Borewell", "बोरवेल"],
  both: ["Municipal and borewell", "नगर निगम और बोरवेल"],
  none: ["None", "नहीं"],
  part: ["Partly furnished", "आंशिक"],
  full: ["Fully furnished", "पूरी"],
  n: ["North", "उत्तर"],
  ne: ["North-east", "उत्तर-पूर्व"],
  e: ["East", "पूर्व"],
  se: ["South-east", "दक्षिण-पूर्व"],
  s: ["South", "दक्षिण"],
  sw: ["South-west", "दक्षिण-पश्चिम"],
  w: ["West", "पश्चिम"],
  nw: ["North-west", "उत्तर-पश्चिम"],
  carpet: ["Carpet area", "कार्पेट क्षेत्रफल"],
  built_up: ["Built-up area", "बिल्ट-अप क्षेत्रफल"],
  super_built_up: ["Super built-up area", "सुपर बिल्ट-अप क्षेत्रफल"],
  bare_shell: ["Bare shell", "खाली ढाँचा"],
  warm_shell: ["Floor, ceiling and wiring are done", "फ़र्श, छत और वायरिंग तैयार"],
  fitted: ["Ready to work in", "काम शुरू करने लायक"],
  shop: ["Shop", "दुकान"],
  office: ["Office", "दफ़्तर"],
  food: ["Restaurant or kitchen", "रेस्तराँ या रसोई"],
  clinic: ["Clinic", "क्लिनिक"],
  school: ["School or coaching", "स्कूल या कोचिंग"],
  storage: ["Storage", "गोदाम"],
  workshop: ["Workshop", "वर्कशॉप"],
  never_used: ["Never used", "कभी उपयोग नहीं हुआ"],
  breakfast: ["Breakfast", "नाश्ता"],
  two: ["Two meals a day", "दिन में दो बार"],
  three: ["Three meals a day", "दिन में तीन बार"],
  women: ["Women", "महिलाएँ"],
  men: ["Men", "पुरुष"],
  everyone: ["Everyone", "सभी"],
  true: ["Yes", "हाँ"],
  false: ["No", "नहीं"],
});

/** The value of one fact of a property in words, with its unit. */
export function factText(lang: Language, key: string, value: unknown): string {
  if (key === "readyBy") return day(String(value), lang);
  if (key === "roadWidthFt") return `${String(value)} ${lang === "hi" ? "फुट" : "ft"}`;
  return factValue(lang, String(value));
}

/** Every refusal a person can see. Codes never change; the text may. Numbers in braces come from the rule set. */
const ERRORS = {
  BAD_REQUEST: [400, "Some details are missing or wrong.", "कुछ जानकारी अधूरी या गलत है।"],
  WRONG_ORIGIN: [403, "This request did not come from our site.", "यह अनुरोध हमारी साइट से नहीं आया।"],
  SIGN_IN: [401, "Sign in first.", "पहले साइन इन करें।"],
  NOT_ALLOWED: [403, "You cannot do this.", "आप यह नहीं कर सकते।"],
  NOT_FOUND: [404, "This does not exist, or you cannot see it.", "यह मौजूद नहीं है या आप इसे नहीं देख सकते।"],
  TOO_MANY: [429, "Too many tries. Wait a little, then try again.", "बहुत बार कोशिश हुई। थोड़ा रुककर फिर कोशिश करें।"],
  SERVER: [
    500,
    "Something went wrong on our side. Your work is not lost. Try again.",
    "हमारी तरफ़ कुछ गड़बड़ हुई। फिर कोशिश करें।",
  ],
  KEY_REUSED: [409, "This request key was used for something else.", "यह अनुरोध कुंजी पहले किसी और काम में उपयोग हुई है।"],
  CHANGED: [
    409,
    "This changed since you opened it. Check the newer version.",
    "आपके खोलने के बाद इसमें बदलाव हुआ है। नया रूप देखें।",
  ],
  PASSKEY_UNKNOWN: [
    404,
    "This passkey was removed from the account. Sign in another way, then add it again.",
    "यह पासकी खाते से हटा दी गई है। किसी और तरीके से साइन इन करें, फिर इसे दोबारा जोड़ें।",
  ],
  CODE_WRONG: [422, "This code is wrong or has expired.", "यह कोड गलत है या इसकी समय सीमा खत्म हो गई।"],
  NO_SMS: [
    422,
    "Sign-in by mobile number is not open yet. Use your email address.",
    "मोबाइल नंबर से साइन इन अभी शुरू नहीं हुआ है। अपना ईमेल पता लिखें।",
  ],
  NO_EMAIL: [
    422,
    "Sign-in by email is not open. Use your mobile number.",
    "ईमेल से साइन इन शुरू नहीं है। अपना मोबाइल नंबर लिखें।",
  ],
  NOT_SENT: [
    503,
    "We could not send the code just now. Try again in a minute.",
    "अभी कोड नहीं भेजा जा सका। एक मिनट बाद फिर कोशिश करें।",
  ],
  DETAILS_NEEDED: [
    422,
    "Add your name and confirm you are 18 or over.",
    "अपना नाम लिखें और पुष्टि करें कि आपकी उम्र 18 या अधिक है।",
  ],
  ACCOUNT_CLOSED: [403, "This account is closed or suspended.", "यह खाता बंद या निलंबित है।"],
  STATE_CLOSED: [
    422,
    "We have not opened in this state yet. Your draft is saved.",
    "इस राज्य में सेवा अभी शुरू नहीं हुई है। आपका ड्राफ़्ट सुरक्षित है।",
  ],
  PIN_FAR: [422, "The map pin is too far from this locality.", "नक्शे का निशान इस इलाके से बहुत दूर है।"],
  POSSIBLE_MATCH: [
    409,
    "This may already be listed. Check the places below.",
    "यह पहले से सूची में हो सकती है। नीचे दी गई जगहें देखें।",
  ],
  ALREADY_LISTED: [
    409,
    "You already have an open offer for this property.",
    "इस संपत्ति के लिए आपका एक प्रस्ताव पहले से खुला है।",
  ],
  CALL_WAITS: [
    409,
    "You already asked for a call. We call at the time you chose.",
    "आपने पहले ही कॉल माँगी है। हम आपके चुने समय पर कॉल करेंगे।",
  ],
  INCOMPLETE: [422, "Finish the missing parts first.", "पहले बाकी जानकारी पूरी करें।"],
  DEPOSIT_TOO_HIGH: [
    422,
    "The law here limits the deposit to {months} months’ rent.",
    "यहाँ के कानून के अनुसार जमा राशि {months} महीने के किराए से अधिक नहीं हो सकती।",
  ],
  PLOT_TOO_SMALL: [
    422,
    "Farmland under {sqft} sq ft cannot be registered here.",
    "यहाँ {sqft} वर्ग फुट से कम खेती की ज़मीन की रजिस्ट्री नहीं होती।",
  ],
  WRONG_STEP: [409, "This cannot be done at this stage.", "इस चरण में यह नहीं किया जा सकता।"],
  FROZEN: [
    409,
    "New contact is paused while we check a question about this property.",
    "इस संपत्ति से जुड़े एक सवाल की जाँच तक नया संपर्क रोका गया है।",
  ],
  BLOCKED: [403, "You cannot contact this person.", "आप इस व्यक्ति से संपर्क नहीं कर सकते।"],
  CALLS_OFF: [403, "The other person has not allowed calls.", "दूसरे व्यक्ति ने कॉल की अनुमति नहीं दी है।"],
  QUIET_HOURS: [
    403,
    "It is late for the other person. Send a message, or call in the morning.",
    "दूसरे व्यक्ति के लिए देर हो चुकी है। संदेश भेजें या सुबह कॉल करें।",
  ],
  PRICE_CHANGED: [409, "The price has changed. See the new one.", "कीमत बदल गई है। नई कीमत देखें।"],
  ONLY_ONCE: [409, "This was used already.", "इसका उपयोग हो चुका है।"],
  NO_ROOM: [
    409,
    "All sponsored places for this kind of property in this city are taken.",
    "इस शहर में ऐसी संपत्ति के लिए सभी प्रायोजित जगहें भरी हैं।",
  ],
  SWITCHED_OFF: [403, "This is not open yet.", "यह अभी शुरू नहीं हुआ है।"],
  RERA_NEEDED: [
    403,
    "A project advert needs a checked RERA number.",
    "परियोजना के विज्ञापन के लिए जाँचा हुआ रेरा नंबर ज़रूरी है।",
  ],
  DISCLOSURE_NEEDED: [
    422,
    "Confirm that you know this person pays us.",
    "पुष्टि करें कि आपको पता है कि यह व्यक्ति हमें भुगतान करता है।",
  ],
  PASSKEY_NEEDED: [
    403,
    "Staff work opens only after signing in with a passkey. Add one in your settings, then sign in with it.",
    "कर्मचारी का काम केवल पासकी से साइन इन करने पर खुलता है। सेटिंग में पासकी जोड़ें, फिर उसी से साइन इन करें।",
  ],
  IDENTITY_NEEDED: [403, "An identity check is needed first.", "पहले पहचान की जाँच ज़रूरी है।"],
  PHONE_NEEDED: [
    403,
    "The buyer needs to confirm a mobile number first.",
    "पहले ख़रीदार को मोबाइल नंबर की पुष्टि करनी होगी।",
  ],
  FILE_REFUSED: [422, "This file type or size is not accepted.", "इस प्रकार या आकार की फ़ाइल स्वीकार नहीं है।"],
  UPLOAD_OFFSET: [409, "Continue the upload from the saved position.", "अपलोड को सुरक्षित स्थान से आगे बढ़ाएँ।"],
  SECOND_PERSON: [403, "A different person must approve this.", "इसे किसी दूसरे व्यक्ति को स्वीकार करना होगा।"],
  RESTRICTED: [
    403,
    "Your account is restricted, so this is not possible right now. Open your account to see why and to appeal.",
    "आपका खाता अभी सीमित है, इसलिए यह नहीं हो सकता। कारण देखने और अपील के लिए अपना खाता खोलें।",
  ],
  APPEAL_ONLY: [
    403,
    "This account is banned. Here you can only appeal and ask for your data.",
    "यह खाता रोका गया है। यहाँ आप केवल अपील कर सकते हैं और अपना डेटा माँग सकते हैं।",
  ],
  FRESH_CHECK: [
    403,
    "Confirm with a code or your passkey that it is you, then try again.",
    "कोड या पासकी से पुष्टि करें कि यह आप ही हैं, फिर कोशिश करें।",
  ],
  CASE_NEEDED: [
    403,
    "This opens only for a case that names it. Your own reports do not count.",
    "यह केवल उसी मामले के लिए खुलता है जिसमें इसका नाम हो। आपकी अपनी शिकायत मान्य नहीं है।",
  ],
  LAST_ADMIN: [409, "At least two administrators must remain.", "कम से कम दो प्रशासक बने रहने चाहिए।"],
  CLAIMED: [409, "A colleague is working on this case.", "एक सहकर्मी इस मामले पर काम कर रहा है।"],
  PAPER_CHANGED: [
    409,
    "The paper was replaced while you had it open. Look at the new one.",
    "आपके देखते समय कागज़ बदल दिया गया। नया कागज़ देखें।",
  ],
  OFFER_EXISTS: [
    409,
    "This person already has another open offer for the property.",
    "इस संपत्ति के लिए इस व्यक्ति का एक और प्रस्ताव खुला है।",
  ],
  VISIT_STARTED: [409, "The visit has begun and cannot be changed.", "विज़िट शुरू हो चुकी है और बदली नहीं जा सकती।"],
  CONTACT_USED: [409, "This number or email belongs to another account.", "यह नंबर या ईमेल किसी दूसरे खाते से जुड़ा है।"],
  VERSION_NEEDED: [
    428,
    "Load the page again before you save, so that no newer change is lost.",
    "सहेजने से पहले पेज फिर खोलें, ताकि कोई नया बदलाव न खोए।",
  ],
  PRICE_NEEDED: [422, "Add the price and every required term first.", "पहले कीमत और सभी ज़रूरी शर्तें भरें।"],
  PAPER_KIND: [
    422,
    "This paper does not fit your role for the property.",
    "यह कागज़ इस संपत्ति में आपकी भूमिका से मेल नहीं खाता।",
  ],
  IDENTITY_NUMBER: [
    422,
    "The file shows a full Aadhaar number, so we deleted it. Send a voter card, PAN card, driving licence or passport.",
    "फ़ाइल में पूरा आधार नंबर दिख रहा है, इसलिए हमने उसे हटा दिया। वोटर कार्ड, पैन कार्ड, ड्राइविंग लाइसेंस या पासपोर्ट भेजें।",
  ],
  ACCOUNT_FULL: [
    422,
    "Your account has no space left. Delete files you no longer need.",
    "आपके खाते में जगह नहीं बची। वे फ़ाइलें हटाएँ जिनकी अब ज़रूरत नहीं।",
  ],
  PLACES_NEEDED: [
    422,
    "This state has no places yet. Import them before you open it.",
    "इस राज्य में अभी कोई जगह नहीं है। खोलने से पहले जगहें जोड़ें।",
  ],
  REASON_NEEDED: [422, "Choose a reason.", "कारण चुनें।"],
  SMALL_TASK: [
    429,
    "Your browser must solve a small task first. This takes a few seconds.",
    "आपके ब्राउज़र को पहले एक छोटा काम हल करना है। इसमें कुछ सेकंड लगते हैं।",
  ],
  OFFICE_RIGHT: [
    403,
    "Your office has not given you this right. Ask the owner or a manager.",
    "आपके दफ़्तर ने आपको यह अधिकार नहीं दिया है। मालिक या मैनेजर से कहें।",
  ],
  IN_OFFICE: [409, "This person already works in an office here.", "यह व्यक्ति यहाँ पहले से किसी दफ़्तर में है।"],
  LAST_OWNER: [409, "An office needs at least one owner.", "दफ़्तर में कम से कम एक मालिक ज़रूरी है।"],
  FILE_KNOWN: [409, "This file was brought in before.", "यह फ़ाइल पहले लाई जा चुकी है।"],
  DAY_FULL: [
    429,
    "The number of new listings for today is reached. Go on tomorrow.",
    "आज के नए प्रस्तावों की संख्या पूरी हो गई। कल आगे बढ़ें।",
  ],
  LINK_ENDED: [
    410,
    "This link was used or has ended. Ask the seller for a new one.",
    "यह लिंक इस्तेमाल हो चुका है या खत्म हो गया। विक्रेता से नया लिंक माँगें।",
  ],
  KEY_ENDED: [401, "This key does not exist or has ended.", "यह कुंजी मौजूद नहीं है या खत्म हो गई।"],
  TRY_LATER: [
    503,
    "A service we need does not answer. Your work is safe. Try again in a few minutes.",
    "एक ज़रूरी सेवा जवाब नहीं दे रही। आपका काम सुरक्षित है। कुछ मिनट बाद फिर कोशिश करें।",
  ],
} as const satisfies Record<string, readonly [number, string, string]>;

export type ErrorCode = keyof typeof ERRORS;
export const ERROR_CODES = Object.keys(ERRORS) as ErrorCode[];

/** What is wrong with one field. The website holds the text for each code in both languages. */
export interface FieldProblem {
  code: string;
  values?: Record<string, string | number>;
}
interface Options {
  fields?: Record<string, string>;
  /** The same fields as codes, for a reader of either language. */
  problems?: Record<string, FieldProblem>;
  extra?: Record<string, unknown>;
}

const fill = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, name: string) => Number(values[name]).toLocaleString("en-IN"));

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields: Record<string, string> | undefined;
  readonly problems: Record<string, FieldProblem> | undefined;
  readonly extra: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, options: Options = {}) {
    super(fill(ERRORS[code][1], options.extra));
    this.code = code;
    this.status = ERRORS[code][0];
    this.fields = options.fields;
    this.problems = options.problems;
    this.extra = options.extra;
  }

  text(language: string): string {
    return fill(ERRORS[this.code][language === "hi" ? 2 : 1], this.extra);
  }
}

/** Every refusal a person can see. Codes never change; the text may. */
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
  INCOMPLETE: [422, "Finish the missing parts first.", "पहले बाकी जानकारी पूरी करें।"],
  DEPOSIT_TOO_HIGH: [
    422,
    "The law here limits the deposit to three months’ rent.",
    "यहाँ के कानून के अनुसार जमा राशि तीन महीने के किराए से अधिक नहीं हो सकती।",
  ],
  PLOT_TOO_SMALL: [
    422,
    "Farmland under 5 decimals (about 2,178 sq ft) cannot be registered here.",
    "यहाँ 5 डिसमिल (लगभग 2,178 वर्ग फुट) से कम खेती की ज़मीन की रजिस्ट्री नहीं होती।",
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
  IDENTITY_NEEDED: [403, "Both of you need an identity check first.", "पहले आप दोनों की पहचान की जाँच ज़रूरी है।"],
  FILE_REFUSED: [422, "This file type or size is not accepted.", "इस प्रकार या आकार की फ़ाइल स्वीकार नहीं है।"],
  UPLOAD_OFFSET: [409, "Continue the upload from the saved position.", "अपलोड को सुरक्षित स्थान से आगे बढ़ाएँ।"],
  SECOND_PERSON: [403, "A different person must approve this.", "इसे किसी दूसरे व्यक्ति को स्वीकार करना होगा।"],
} as const satisfies Record<string, readonly [number, string, string]>;

export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields: Record<string, string> | undefined;
  readonly extra: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, options: { fields?: Record<string, string>; extra?: Record<string, unknown> } = {}) {
    super(ERRORS[code][1]);
    this.code = code;
    this.status = ERRORS[code][0];
    this.fields = options.fields;
    this.extra = options.extra;
  }

  text(language: string): string {
    return ERRORS[this.code][language === "hi" ? 2 : 1];
  }
}

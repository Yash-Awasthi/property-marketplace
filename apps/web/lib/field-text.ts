import type { Language } from "./site";

/** What the API says about one field: a code, and the values its text needs. */
export interface FieldProblem {
  code: string;
  values?: Record<string, string | number>;
}

/** One text in both languages for each code of a field error. Values stand in braces. */
export const FIELD_TEXTS = {
  needed: ["Fill this in", "इसे भरें"],
  wrong: ["Check this value", "यह जानकारी जाँचें"],
  wrong_choice: ["Choose one of the options", "दिए गए विकल्पों में से चुनें"],
  unknown_field: ["This field is not known", "यह जानकारी पहचानी नहीं गई"],
  not_a_number: ["Enter a number", "संख्या लिखें"],
  not_whole: ["Enter a whole number", "पूरी संख्या लिखें"],
  not_a_date: ["Enter a date", "तारीख लिखें"],
  not_an_address: ["Enter a full web address", "पूरा वेब पता लिखें"],
  too_small: ["Enter {least} or more", "{least} या उससे अधिक लिखें"],
  too_large: ["Enter {most} or less", "{most} या उससे कम लिखें"],
  too_short: ["Write at least {least} characters", "कम से कम {least} अक्षर लिखें"],
  too_long: ["Write at most {most} characters", "अधिक से अधिक {most} अक्षर लिखें"],
  too_few: ["Choose at least {least}", "कम से कम {least} चुनें"],
  too_many: ["Choose at most {most}", "अधिक से अधिक {most} चुनें"],
  not_the_same: ["These two must be the same", "ये दोनों एक जैसे होने चाहिए"],

  pin_code: ["PIN code has 6 digits", "पिन कोड में 6 अंक होते हैं"],
  pin_code_place: ["This PIN code does not belong to the chosen place", "यह पिन कोड चुनी जगह का नहीं है"],
  district_place: ["The chosen place is in another district", "चुनी जगह दूसरे ज़िले में है"],
  place: ["Choose a place from the list", "सूची से जगह चुनें"],
  ulpin: ["ULPIN has 14 letters and digits", "यूएलपिन में 14 अक्षर और अंक होते हैं"],
  ulpin_place: [
    "This ULPIN and the place on the map do not fit together",
    "यह यूएलपिन और नक्शे पर चुनी जगह आपस में मेल नहीं खाते",
  ],
  khasra_needed: ["Enter the khasra or survey number", "खसरा या सर्वे नंबर लिखें"],
  building_needed: ["Enter the building or project name", "इमारत या प्रोजेक्ट का नाम लिखें"],
  unit_needed: ["Enter the flat or unit number", "फ़्लैट या यूनिट नंबर लिखें"],
  unit_in_address: ["Leave out the flat or unit number. It stays private", "फ़्लैट या यूनिट नंबर यहाँ न लिखें। वह निजी रहता है"],
  project_name_needed: ["Enter the name of the project", "प्रोजेक्ट का नाम लिखें"],
  rera_needed: [
    "Enter the RERA number, or say why the project does not need one",
    "रेरा नंबर लिखें, या बताएँ कि प्रोजेक्ट को इसकी ज़रूरत क्यों नहीं",
  ],
  registration_format: [
    "This does not look like a registration number of this state",
    "यह इस राज्य के पंजीकरण नंबर जैसा नहीं है",
  ],
  unit_type_twin: ["Another unit type has this name", "इस नाम का एक और यूनिट प्रकार है"],
  registration_twin: ["This number is in the list already", "यह नंबर सूची में पहले से है"],
  house_needed: [
    "Enter the municipal number, or the house number with its street or ward",
    "नगर निगम का नंबर, या गली या वार्ड के साथ मकान नंबर लिखें",
  ],
  boundary_needed: ["Draw the boundary of the land", "ज़मीन की सीमा बनाएँ"],
  boundary_part: ["Draw the part of the khasra you are offering", "खसरे का जो हिस्सा दे रहे हैं, उसकी सीमा बनाएँ"],
  boundary_crossed: ["The sides of the boundary cross each other", "सीमा की रेखाएँ एक दूसरे को काटती हैं"],
  boundary_repeated: ["The boundary has the same corner twice", "सीमा में एक ही कोना दो बार है"],
  boundary_pin: ["The pin must be inside the boundary", "निशान सीमा के अंदर होना चाहिए"],
  outside_india: ["This place is outside India", "यह जगह भारत से बाहर है"],
  only_brokers: ["Only a broker can ask for brokerage", "ब्रोकरेज केवल ब्रोकर माँग सकता है"],
  outside_signed: [
    "This is more than a tenth away from the price the owner signed for. Send a new letter first",
    "यह उस कीमत से दसवें हिस्से से ज़्यादा अलग है जिस पर मालिक ने दस्तख़त किए। पहले नया पत्र भेजें",
  ],
  range_without_price: [
    "The broker’s price must lie between the lowest and the highest",
    "ब्रोकर की कीमत सबसे कम और सबसे ज़्यादा के बीच होनी चाहिए",
  ],
  public_place: ["Agree that everyone can see the exact place on the map", "सहमति दें कि नक्शे पर सही जगह सबको दिखेगी"],

  price_needed: ["Enter the price", "कीमत लिखें"],
  deposit_needed: ["Enter the deposit. Write 0 if there is none", "जमा राशि लिखें। न हो तो 0 लिखें"],
  maintenance_needed: ["Enter the maintenance. Write 0 if there is none", "रखरखाव लिखें। न हो तो 0 लिखें"],
  available_needed: ["Enter the date from which it is available", "कब से उपलब्ध है, वह तारीख लिखें"],
  notice_needed: ["Enter the notice period in days", "नोटिस की अवधि दिनों में लिखें"],
  words: ["Change the marked words", "चिह्नित शब्द बदलें"],
  add_first: ["Add this to your business first", "पहले इसे अपने व्यवसाय में जोड़ें"],
  stay_here: [
    "Keep to the property shown here. Other property and deals outside the site are not passed on",
    "यहाँ दिखाई गई संपत्ति की ही बात करें। दूसरी संपत्ति और साइट से बाहर के सौदे आगे नहीं भेजे जाते",
  ],
  contact_in_text: ["Leave out phone numbers, emails and links", "फ़ोन नंबर, ईमेल और लिंक न लिखें"],

  contact: ["Enter a mobile number or an email address", "मोबाइल नंबर या ईमेल पता लिखें"],
  contact_own: ["Enter the owner's number, not yours", "अपना नहीं, मालिक का नंबर लिखें"],
  contact_other: ["Enter the other person's number or email", "दूसरे व्यक्ति का नंबर या ईमेल लिखें"],
  security_channel: ["Keep SMS or email on for security notices", "सुरक्षा सूचना के लिए एसएमएस या ईमेल चालू रखें"],
  security_notices: ["Security notices stay on", "सुरक्षा सूचनाएँ चालू रहती हैं"],
  nothing_changed: ["Nothing was changed", "कुछ बदला नहीं गया"],

  time_soon: ["Choose a time in the next {days} days", "अगले {days} दिनों में कोई समय चुनें"],
  photo_used: ["A photo is part of another entry already", "एक फ़ोटो पहले से किसी दूसरी प्रविष्टि में है"],
  call_hours: ["Choose a time from {from} to {to} o’clock", "{from} से {to} बजे के बीच का समय चुनें"],
  time_past: ["Choose a time that has not passed", "वह समय चुनें जो बीता न हो"],
  subject_needed: ["Say what you are reporting", "बताएँ कि शिकायत किस बारे में है"],
  reason_needed: ["Choose or write a reason", "कारण चुनें या लिखें"],
  complaint_needed: ["Private chats open only for a named complaint", "निजी बातचीत केवल दर्ज शिकायत पर खुलती है"],
  area_needed: ["Send the visible area", "दिख रहा इलाका भेजें"],
  area_too_big: ["Choose a smaller area on the map", "नक्शे पर छोटा इलाका चुनें"],
  room_unknown: ["Unknown room", "यह कमरा नहीं मिला"],
  people_page: ["Suspend an account on the People page", "खाता लोगों वाले पेज से रोकें"],
  incident_open: ["Tell the people and report to the Board first", "पहले लोगों को बताएँ और बोर्ड को सूचना दें"],
  second_person: ["Name the second administrator", "दूसरे प्रशासक का नाम दें"],
} as const satisfies Record<string, readonly [english: string, hindi: string]>;

export type FieldCode = keyof typeof FIELD_TEXTS;

/** The text for a field error in the reader's language. An unknown code gets the general text. */
export function fieldText(lang: Language, { code, values = {} }: FieldProblem): string {
  const texts = Object.hasOwn(FIELD_TEXTS, code) ? FIELD_TEXTS[code as FieldCode] : FIELD_TEXTS.wrong;
  return texts[lang === "hi" ? 1 : 0].replace(/\{(\w+)\}/g, (_all, name: string) => {
    const value = values[name];
    return typeof value === "number" ? value.toLocaleString("en-IN") : (value ?? "");
  });
}

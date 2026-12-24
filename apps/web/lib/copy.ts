import type { Language } from "./site";

const en = {
  title: "Buy, sell and rent homes, buildings and land",
  description:
    "Every property has one page with its price, exact map position, the checks it has passed and all of its sellers. Starting in Raipur.",
  skip: "Skip to content",
  nav: { label: "Main", buy: "Buy", rent: "Rent", list: "List a property", otherLanguage: "हिन्दी" },
  hero: {
    heading: ["Every property once.", "All its sellers together."],
    body: "Homes, buildings and land for sale and rent. One page shows the price, the exact place, what has been checked and everyone selling it.",
    place: "Starting in Raipur, then across India.",
  },
  search: {
    label: "Search properties",
    intent: "Buy or rent",
    buy: "Buy",
    rent: "Rent",
    type: "Property type",
    types: { any: "Any type", home: "House", flat: "Flat", building: "Building", plot: "Plot", farmland: "Farmland" },
    place: "Locality or village",
    example: "Shankar Nagar",
    submit: "Search",
  },
  map: {
    label: "Illustration of farm plots turning into a town, with one plot raised out of the ground.",
    hint: "Point at or tap any plot",
    example: "Illustration, not a listing",
    sellers: "Owner and brokers share one page",
    kinds: { field: "Farmland", pond: "Pond", plot: "Plot", house: "House", building: "Building" },
    squareFeet: "sq ft",
    acres: "acre",
  },
  sellers: {
    heading: "See who is selling, side by side",
    body: "The same house often appears again and again, at different prices, from people you cannot tell apart. Here a second seller joins the page that already exists.",
    note: "You choose who to contact. Nobody else gets your enquiry.",
    caption: "Example of the sellers section on a property page",
    columns: ["Seller", "Right to sell", "Price"],
    rows: [
      { who: "Owner", proof: "Ownership papers reviewed", price: "₹48,00,000" },
      { who: "Broker", proof: "Owner’s consent and RERA number checked", price: "₹49,50,000" },
      { who: "Broker", proof: "Owner’s consent and RERA number checked", price: "₹49,00,000" },
    ],
  },
  checks: {
    heading: "A badge tells you exactly what was checked",
    body: "Each one opens to show the method and date. It also tells you what it cannot prove, so you know what to ask before you pay.",
    columns: ["Check", "What we look at", "What it does not prove"],
    rows: [
      { name: "Identity", looks: "The seller is the person they say they are", not: "That they own the property" },
      { name: "Right to sell", looks: "Ownership papers, or the owner’s consent", not: "That nobody else has a claim" },
      { name: "Place", looks: "The map pin matches the typed address", not: "The exact boundary on the ground" },
      { name: "Project", looks: "The RERA number and what it covers", not: "That the builder will finish on time" },
      {
        name: "Availability",
        looks: "The seller confirmed it in the last 14 days",
        not: "That it will still be free tomorrow",
      },
    ],
  },
  safety: {
    heading: "Talk without giving out your number",
    body: "Chat, call and book visits on the site. You decide who may call you, and you can stop it at any time. If someone asks for money before a visit, you see a warning first.",
    chatLabel: "Example conversation",
    seller: "Broker",
    you: "You",
    messages: ["Can I see the house on Saturday?", "Yes. Send ₹500 for the gate pass first."],
    warning: "Do not pay before you visit. Real sellers do not need a gate pass fee.",
    report: "You can report this message in one step.",
  },
  land: {
    heading: "Land needs more than photos",
    body: "Two plots can look the same and be very different to own. A land page puts the facts that matter first.",
    facts: [
      {
        name: "Khasra number and boundary",
        text: "Drawn on the map. If two plots overlap, both are held until a person has looked.",
      },
      { name: "Land use", text: "Farm or converted, with the order that shows it." },
      {
        name: "Who may buy",
        text: "Rules differ by state and for tribal land. You see them before you contact anyone.",
      },
      { name: "Papers", text: "What the seller has given, what is missing and what was reviewed." },
    ],
  },
  list: {
    heading: "Selling or letting?",
    body: "Owners, brokers and builders can all list. You need the exact place on the map, the address and a price. Photos, video, 360 views and 3D models are all welcome. It is free.",
    action: "List a property",
  },
  footer: {
    about: "Property for sale and rent in India, starting in Raipur.",
    emergency: "In danger? Call 112. Lost money online? Call 1930.",
  },
  searchPage: { title: "Search" },
  listPage: {
    title: "List a property",
    body: "It is free. Your answers are kept on this device until you send them, so you can stop and come back.",
    ready: "What to have ready",
    items: [
      "The exact place on the map and the full address",
      "The price, or the rent and deposit",
      "The khasra, flat or house number",
      "Ownership papers, or the owner’s consent",
      "The RERA number, if it is a project that needs one",
      "Photos, and any video, 360 views or 3D models",
    ],
  },
  notFound: { heading: "This page does not exist", back: "Go to the first page" },
};

export type Copy = typeof en;

const hi: Copy = {
  title: "घर, इमारत और ज़मीन खरीदें, बेचें और किराए पर लें",
  description: "हर संपत्ति का एक ही पेज, जिस पर कीमत, नक्शे पर सही जगह, हुई जाँचें और उसके सभी विक्रेता दिखते हैं। शुरुआत रायपुर से।",
  skip: "सीधे मुख्य भाग पर जाएँ",
  nav: { label: "मुख्य", buy: "खरीदें", rent: "किराए पर लें", list: "संपत्ति डालें", otherLanguage: "English" },
  hero: {
    heading: ["हर संपत्ति एक बार।", "सभी विक्रेता एक साथ।"],
    body: "घर, इमारत और ज़मीन, बिक्री और किराए के लिए। एक ही पेज पर कीमत, सही जगह, हुई जाँचें और उसे बेचने वाले सभी लोग।",
    place: "शुरुआत रायपुर से, फिर पूरे भारत में।",
  },
  search: {
    label: "संपत्ति खोजें",
    intent: "खरीदें या किराए पर लें",
    buy: "खरीदें",
    rent: "किराया",
    type: "संपत्ति का प्रकार",
    types: { any: "सभी प्रकार", home: "मकान", flat: "फ़्लैट", building: "इमारत", plot: "प्लॉट", farmland: "खेती की ज़मीन" },
    place: "मोहल्ला या गाँव",
    example: "शंकर नगर",
    submit: "खोजें",
  },
  map: {
    label: "चित्र: खेत धीरे-धीरे शहर में बदलते हैं और एक प्लॉट ज़मीन से ऊपर उठा हुआ है।",
    hint: "किसी भी प्लॉट को छूकर देखें",
    example: "केवल चित्र, असली संपत्ति नहीं",
    sellers: "मालिक और ब्रोकर एक ही पेज पर",
    kinds: { field: "खेती की ज़मीन", pond: "तालाब", plot: "प्लॉट", house: "मकान", building: "इमारत" },
    squareFeet: "वर्ग फुट",
    acres: "एकड़",
  },
  sellers: {
    heading: "कौन बेच रहा है, एक साथ देखें",
    body: "अक्सर एक ही मकान बार-बार, अलग-अलग कीमत पर दिखता है और पता नहीं चलता कि बेचने वाला कौन है। यहाँ दूसरा विक्रेता उसी पेज से जुड़ता है जो पहले से बना है।",
    note: "किससे बात करनी है, यह आप चुनते हैं। आपकी पूछताछ किसी और को नहीं जाती।",
    caption: "संपत्ति पेज पर विक्रेताओं वाले भाग का उदाहरण",
    columns: ["विक्रेता", "बेचने का अधिकार", "कीमत"],
    rows: [
      { who: "मालिक", proof: "मालिकाना कागज़ देखे गए", price: "₹48,00,000" },
      { who: "ब्रोकर", proof: "मालिक की सहमति और रेरा नंबर जाँचा गया", price: "₹49,50,000" },
      { who: "ब्रोकर", proof: "मालिक की सहमति और रेरा नंबर जाँचा गया", price: "₹49,00,000" },
    ],
  },
  checks: {
    heading: "हर बैज बताता है कि ठीक-ठीक क्या जाँचा गया",
    body: "बैज खोलने पर जाँच का तरीका और तारीख दिखती है। यह भी दिखता है कि उससे क्या साबित नहीं होता, ताकि पैसे देने से पहले आप सही सवाल पूछ सकें।",
    columns: ["जाँच", "हम क्या देखते हैं", "इससे क्या साबित नहीं होता"],
    rows: [
      { name: "पहचान", looks: "विक्रेता वही है जो वह बताता है", not: "कि संपत्ति उसी की है" },
      { name: "बेचने का अधिकार", looks: "मालिकाना कागज़ या मालिक की सहमति", not: "कि किसी और का दावा नहीं है" },
      { name: "जगह", looks: "नक्शे का निशान लिखे पते से मेल खाता है", not: "ज़मीन पर सही सीमा" },
      { name: "प्रोजेक्ट", looks: "रेरा नंबर और उसमें क्या शामिल है", not: "कि बिल्डर समय पर काम पूरा करेगा" },
      { name: "उपलब्धता", looks: "विक्रेता ने पिछले 14 दिनों में पुष्टि की", not: "कि कल भी उपलब्ध रहेगी" },
    ],
  },
  safety: {
    heading: "अपना नंबर दिए बिना बात करें",
    body: "चैट, कॉल और मुलाकात, सब साइट पर। आपको कौन कॉल कर सकता है, यह आप तय करते हैं और जब चाहें रोक सकते हैं। कोई देखने से पहले पैसे माँगे, तो पहले चेतावनी दिखती है।",
    chatLabel: "बातचीत का उदाहरण",
    seller: "ब्रोकर",
    you: "आप",
    messages: ["क्या मैं शनिवार को मकान देख सकता हूँ?", "हाँ। पहले गेट पास के ₹500 भेजिए।"],
    warning: "देखने से पहले पैसे न दें। असली विक्रेता को गेट पास की फ़ीस नहीं चाहिए होती।",
    report: "आप इस संदेश की शिकायत एक ही बार में कर सकते हैं।",
  },
  land: {
    heading: "ज़मीन के लिए केवल तस्वीरें काफ़ी नहीं",
    body: "दो प्लॉट एक जैसे दिख सकते हैं, पर उनका मालिक बनना बहुत अलग हो सकता है। ज़मीन के पेज पर सबसे ज़रूरी बातें सबसे पहले आती हैं।",
    facts: [
      { name: "खसरा नंबर और सीमा", text: "नक्शे पर बनी हुई। दो प्लॉट एक-दूसरे पर चढ़ें, तो जाँच होने तक दोनों रोक दिए जाते हैं।" },
      { name: "ज़मीन का उपयोग", text: "खेती की या डायवर्टेड, और उसका आदेश।" },
      { name: "कौन खरीद सकता है", text: "नियम हर राज्य में और आदिवासी ज़मीन के लिए अलग हैं। संपर्क करने से पहले ही दिख जाते हैं।" },
      { name: "कागज़", text: "विक्रेता ने क्या दिया, क्या बाकी है और क्या देखा गया।" },
    ],
  },
  list: {
    heading: "बेचना या किराए पर देना है?",
    body: "मालिक, ब्रोकर और बिल्डर, सभी संपत्ति डाल सकते हैं। नक्शे पर सही जगह, पता और कीमत ज़रूरी है। फ़ोटो, वीडियो, 360 व्यू और 3D मॉडल भी डाल सकते हैं। यह मुफ़्त है।",
    action: "संपत्ति डालें",
  },
  footer: {
    about: "भारत में बिक्री और किराए की संपत्ति, शुरुआत रायपुर से।",
    emergency: "खतरे में हैं? 112 पर कॉल करें। ऑनलाइन ठगी हुई? 1930 पर कॉल करें।",
  },
  searchPage: { title: "खोज" },
  listPage: {
    title: "संपत्ति डालें",
    body: "यह मुफ़्त है। भेजने तक आपके जवाब इसी उपकरण पर रहते हैं, इसलिए रुककर बाद में आगे बढ़ सकते हैं।",
    ready: "क्या तैयार रखें",
    items: [
      "नक्शे पर सही जगह और पूरा पता",
      "कीमत, या किराया और जमा राशि",
      "खसरा, फ़्लैट या मकान नंबर",
      "मालिकाना कागज़ या मालिक की सहमति",
      "रेरा नंबर, यदि प्रोजेक्ट के लिए ज़रूरी हो",
      "फ़ोटो, और वीडियो, 360 व्यू या 3D मॉडल, यदि हों",
    ],
  },
  notFound: { heading: "यह पेज मौजूद नहीं है", back: "पहले पेज पर जाएँ" },
};

export const COPY: Record<Language, Copy> = { en, hi };

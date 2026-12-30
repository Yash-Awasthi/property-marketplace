import type { Language } from "./site";

const en = {
  title: "Buy, sell and rent homes, buildings and land",
  description:
    "Every property has one page with its price, its place on the map, the checks it has passed and all of its sellers. Starting in Raipur.",
  skip: "Skip to content",
  nav: { label: "Main", buy: "Buy", rent: "Rent", list: "List a property", otherLanguage: "हिन्दी" },
  hero: {
    heading: ["Every property once.", "All its sellers together."],
    body: "Homes, buildings and land for sale and rent. One page shows the price, the place on the map, what has been checked and everyone selling it.",
    place: "Starting in Raipur, then across India.",
  },
  search: {
    label: "Search properties",
    intent: "Buy or rent",
    buy: "Buy",
    rent: "Rent",
    type: "Property type",
    anyType: "Any type",
    place: "Locality or village",
    example: "Shankar Nagar",
    submit: "Search",
  },
  map: {
    label: "Illustration of farm plots turning into a town, with one plot raised out of the ground.",
    hint: "Press any plot to see real ones like it",
    example: "Illustration, not a listing",
    sellers: "Owner and brokers share one page",
    kinds: { field: "Farmland", pond: "Pond", plot: "Plot", house: "House", building: "Building" },
    see: {
      field: "See farmland for sale",
      pond: "See farmland for sale",
      plot: "See plots for sale",
      house: "See houses for sale",
      building: "See buildings for sale",
    },
    squareFeet: "sq ft",
    acres: "acre",
  },
  sellers: {
    heading: "See who is selling, side by side",
    body: "The same house often appears again and again, at different prices, from people you cannot tell apart. Here a second seller of the same property joins the page that already exists.",
    note: "You choose who to contact. Nobody else gets your enquiry.",
    caption: "Example only, not real sellers or prices: the sellers section of a property page",
    columns: ["Seller", "Right to sell", "Price"],
    rows: [
      { who: "Owner", proof: "Ownership papers reviewed", price: "₹48,00,000" },
      { who: "Broker", proof: "Owner’s consent and RERA number checked", price: "₹49,50,000" },
      { who: "Broker", proof: "Owner’s consent and RERA number checked", price: "₹49,00,000" },
    ],
  },
  checks: {
    heading: "A badge tells you exactly what was checked",
    body: "A badge on a property page opens to show how and when it was checked. It also tells you what it cannot prove, so you know what to ask before you pay.",
    columns: ["Check", "What we look at", "What it does not prove"],
    rows: [
      { name: "Identity", looks: "The seller is the person they say they are", not: "That they own the property" },
      {
        name: "Right to sell",
        looks: "Ownership papers, the owner’s consent, a power of attorney or the project’s registration",
        not: "That nobody else has a claim",
      },
      {
        name: "Place",
        looks: "The seller puts the pin on the spot. It and the PIN code are compared with the chosen locality",
        not: "That the typed address or the boundary is right on the ground",
      },
      {
        name: "Project",
        looks: "The project’s RERA registration, or why it needs none",
        not: "That the builder will finish on time",
      },
      {
        name: "Availability",
        looks: "The seller is asked to confirm every 14 days, or the offer is paused",
        not: "That it will still be free tomorrow",
      },
    ],
  },
  safety: {
    heading: "Talk without giving out your number",
    body: "Chat, call and book visits on the site. In each chat you choose whether the other person may call you, and you can take it back. A call shows no phone number. A message that asks for a gate pass or a one-time code reaches you with a warning. A phone number typed in a chat is not delivered.",
    chatLabel: "Example conversation",
    seller: "Broker",
    you: "You",
    messages: ["Can I see the house on Saturday?", "Yes. Send ₹500 for the gate pass first."],
    warning: "Do not pay before you visit. Real sellers do not need a gate pass fee.",
    report: "You can report the message from the chat.",
  },
  land: {
    heading: "Land needs more than photos",
    body: "Two plots can look the same and be very different to own. A land page puts the facts that matter first.",
    facts: [
      {
        name: "Khasra number and boundary",
        text: "The seller can draw the plot on the map. If it overlaps a listed plot and the seller says it is another one, the new listing waits for a reviewer.",
      },
      { name: "Land use", text: "Farm or converted, and whether the conversion order has been reviewed." },
      {
        name: "Who may buy",
        text: "A farmland page says who may buy it in that state. You see this before you contact anyone.",
      },
      { name: "Papers", text: "What the seller has given, what is missing and what was reviewed." },
    ],
  },
  list: {
    heading: "Selling or letting?",
    body: "Owners, brokers and builders can all list. You need the exact place on the map, which everyone will see, the address, a price and photos. Photos, video, 360 views and 3D models are all welcome.",
    action: "List a property",
  },
  footer: {
    about: "Property for sale and rent in India, starting in Raipur.",
    emergency: ["In danger, call", "Online fraud, call"],
  },
  searchPage: { title: "Search" },
  listPage: {
    title: "List a property",
    body: "Most answers are kept on this device until you send them, so you can stop and come back. The pin, the boundary and the flat, khasra or municipal number are not kept.",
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
};

export type Copy = typeof en;

const hi: Copy = {
  title: "घर, इमारत और ज़मीन खरीदें, बेचें और किराए पर लें",
  description: "हर संपत्ति का एक ही पेज, जिस पर कीमत, नक्शे पर जगह, हुई जाँचें और उसके सभी विक्रेता दिखते हैं। शुरुआत रायपुर से।",
  skip: "सीधे मुख्य भाग पर जाएँ",
  nav: { label: "मुख्य", buy: "खरीदें", rent: "किराए पर लें", list: "संपत्ति डालें", otherLanguage: "English" },
  hero: {
    heading: ["हर संपत्ति एक बार।", "सभी विक्रेता एक साथ।"],
    body: "घर, इमारत और ज़मीन, बिक्री और किराए के लिए। एक ही पेज पर कीमत, नक्शे पर जगह, हुई जाँचें और उसे बेचने वाले सभी लोग।",
    place: "शुरुआत रायपुर से, फिर पूरे भारत में।",
  },
  search: {
    label: "संपत्ति खोजें",
    intent: "खरीदें या किराए पर लें",
    buy: "खरीदें",
    rent: "किराया",
    type: "संपत्ति का प्रकार",
    anyType: "सभी प्रकार",
    place: "इलाका या गाँव",
    example: "शंकर नगर",
    submit: "खोजें",
  },
  map: {
    label: "चित्र: खेत धीरे-धीरे शहर में बदलते हैं और एक प्लॉट ज़मीन से ऊपर उठा हुआ है।",
    hint: "किसी प्लॉट को दबाएँ और वैसी असली संपत्तियाँ देखें",
    example: "केवल चित्र, असली संपत्ति नहीं",
    sellers: "मालिक और ब्रोकर एक ही पेज पर",
    kinds: { field: "खेती की ज़मीन", pond: "तालाब", plot: "प्लॉट", house: "मकान", building: "इमारत" },
    see: {
      field: "बिक्री की खेती की ज़मीन देखें",
      pond: "बिक्री की खेती की ज़मीन देखें",
      plot: "बिक्री के प्लॉट देखें",
      house: "बिक्री के मकान देखें",
      building: "बिक्री की इमारतें देखें",
    },
    squareFeet: "वर्ग फुट",
    acres: "एकड़",
  },
  sellers: {
    heading: "कौन बेच रहा है, एक साथ देखें",
    body: "अक्सर एक ही मकान बार-बार, अलग-अलग कीमत पर दिखता है और पता नहीं चलता कि बेचने वाला कौन है। यहाँ उसी संपत्ति का दूसरा विक्रेता उसी पेज से जुड़ता है जो पहले से बना है।",
    note: "किससे बात करनी है, यह आप चुनते हैं। आपकी पूछताछ किसी और को नहीं जाती।",
    caption: "केवल उदाहरण, असली विक्रेता या कीमत नहीं: संपत्ति पेज का विक्रेताओं वाला भाग",
    columns: ["विक्रेता", "बेचने का अधिकार", "कीमत"],
    rows: [
      { who: "मालिक", proof: "मालिकाना कागज़ देखे गए", price: "₹48,00,000" },
      { who: "ब्रोकर", proof: "मालिक की सहमति और रेरा नंबर जाँचा गया", price: "₹49,50,000" },
      { who: "ब्रोकर", proof: "मालिक की सहमति और रेरा नंबर जाँचा गया", price: "₹49,00,000" },
    ],
  },
  checks: {
    heading: "हर बैज बताता है कि ठीक-ठीक क्या जाँचा गया",
    body: "संपत्ति पेज का बैज खोलने पर दिखता है कि जाँच कैसे और कब हुई। यह भी दिखता है कि उससे क्या साबित नहीं होता, ताकि पैसे देने से पहले आप सही सवाल पूछ सकें।",
    columns: ["जाँच", "हम क्या देखते हैं", "इससे क्या साबित नहीं होता"],
    rows: [
      { name: "पहचान", looks: "विक्रेता वही है जो वह बताता है", not: "कि संपत्ति उसी की है" },
      {
        name: "बेचने का अधिकार",
        looks: "मालिकाना कागज़, मालिक की सहमति, मुख्तारनामा या प्रोजेक्ट का पंजीकरण",
        not: "कि किसी और का दावा नहीं है",
      },
      {
        name: "जगह",
        looks: "विक्रेता निशान सही जगह पर रखता है। निशान और पिन कोड को चुने हुए इलाके से मिलाया जाता है",
        not: "कि लिखा पता या सीमा ज़मीन पर सही है",
      },
      {
        name: "प्रोजेक्ट",
        looks: "प्रोजेक्ट का रेरा पंजीकरण, या वह क्यों ज़रूरी नहीं",
        not: "कि बिल्डर समय पर काम पूरा करेगा",
      },
      {
        name: "उपलब्धता",
        looks: "विक्रेता से हर 14 दिन में पुष्टि माँगी जाती है। पुष्टि न मिले तो प्रस्ताव रोक दिया जाता है",
        not: "कि कल भी उपलब्ध रहेगी",
      },
    ],
  },
  safety: {
    heading: "अपना नंबर दिए बिना बात करें",
    body: "बातचीत, कॉल और विज़िट, सब साइट पर। हर बातचीत में आप तय करते हैं कि सामने वाला आपको कॉल कर सकता है या नहीं, और यह अनुमति वापस ले सकते हैं। कॉल में फ़ोन नंबर नहीं दिखता। गेट पास या ओटीपी माँगने वाला संदेश आप तक चेतावनी के साथ पहुँचता है। बातचीत में लिखा फ़ोन नंबर आगे नहीं भेजा जाता।",
    chatLabel: "बातचीत का उदाहरण",
    seller: "ब्रोकर",
    you: "आप",
    messages: ["क्या मैं शनिवार को मकान देख सकता हूँ?", "हाँ। पहले गेट पास के ₹500 भेजिए।"],
    warning: "देखने से पहले पैसे न दें। असली विक्रेता को गेट पास की फ़ीस नहीं चाहिए होती।",
    report: "आप बातचीत से ही इस संदेश की शिकायत कर सकते हैं।",
  },
  land: {
    heading: "ज़मीन के लिए केवल तस्वीरें काफ़ी नहीं",
    body: "दो प्लॉट एक जैसे दिख सकते हैं, पर उनके मालिकाना हक में बहुत फ़र्क हो सकता है। ज़मीन के पेज पर सबसे ज़रूरी बातें सबसे पहले आती हैं।",
    facts: [
      {
        name: "खसरा नंबर और सीमा",
        text: "विक्रेता प्लॉट को नक्शे पर बना सकता है। अगर वह सूची में पहले से मौजूद किसी प्लॉट पर चढ़े और विक्रेता कहे कि यह दूसरा प्लॉट है, तो नया प्रस्ताव जाँचकर्ता के देखने तक रुकता है।",
      },
      { name: "ज़मीन का उपयोग", text: "खेती की या डायवर्टेड, और डायवर्शन आदेश जाँचा गया है या नहीं।" },
      {
        name: "कौन खरीद सकता है",
        text: "खेती की ज़मीन के पेज पर लिखा होता है कि उस राज्य में उसे कौन खरीद सकता है। यह संपर्क करने से पहले ही दिखता है।",
      },
      { name: "कागज़", text: "विक्रेता ने क्या दिया, क्या बाकी है और क्या देखा गया।" },
    ],
  },
  list: {
    heading: "बेचना या किराए पर देना है?",
    body: "मालिक, ब्रोकर और बिल्डर, सभी संपत्ति डाल सकते हैं। नक्शे पर सही जगह, जो सबको दिखेगी, पता, कीमत और फ़ोटो ज़रूरी हैं। फ़ोटो, वीडियो, 360 व्यू और 3D मॉडल भी डाल सकते हैं।",
    action: "संपत्ति डालें",
  },
  footer: {
    about: "भारत में बिक्री और किराए की संपत्ति, शुरुआत रायपुर से।",
    emergency: ["खतरे में कॉल करें:", "ऑनलाइन ठगी पर कॉल करें:"],
  },
  searchPage: { title: "खोज" },
  listPage: {
    title: "संपत्ति डालें",
    body: "भेजने तक ज़्यादातर जवाब इसी डिवाइस पर रहते हैं, इसलिए रुककर बाद में आगे बढ़ सकते हैं। निशान, सीमा और फ़्लैट, खसरा या नगर निगम का नंबर नहीं रखे जाते।",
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
};

export const COPY: Record<Language, Copy> = { en, hi };

/** A project is known by its name. One listed before names were asked for shows its address. */
export const projectTitle = (project: { projectName?: string | null; typedAddress: string }) =>
  project.projectName || project.typedAddress;

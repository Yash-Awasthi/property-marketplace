import { expect, test } from "vitest";
import { fileName, holdReason } from "../src/words.ts";

/** Every sentence with every value in its place. */
const mix = (sentences: string[], values: string[]) =>
  sentences.flatMap((sentence) => values.map((value) => sentence.replace("#", value)));

const NUMBERS = [
  "9876543210",
  "98765 43210",
  "98-76-54-32-10",
  "+91 9876543210",
  "+91-98765-43210",
  "9 8 7 6 5 4 3 2 1 0",
  "98765.43210",
  "९८७६५४३२१०",
  "nau aath saat chhe paanch char teen do ek shunya",
  "nine eight seven six five four three two one zero",
  "नौ आठ सात छह पाँच चार तीन दो एक शून्य",
  "98765 four three two one zero",
  "98765432IO".replace("IO", "1O"),
  "9876 5432 10",
];

const CONTACT = [
  ...mix(
    [
      "#",
      "Call me on #",
      "My number is #, call after 6",
      "mera number # hai",
      "is pe call karo #",
      "मेरा नंबर # है",
      "इस पर फ़ोन करें #",
      "Is it available? #",
      "Price is 45 lakh. #",
      "Plot 1200 sq ft, # for details",
    ],
    NUMBERS,
  ),
  ...mix(
    ["Mail me at #", "# par bhejo", "मुझे # पर लिखें"],
    ["raj@example.com", "raj.kumar@gmail.com", "raj at gmail", "raj [at] yahoo", "raj@okaxis", "raj.k@ybl"],
  ),
  ...mix(
    ["See photos at #", "# dekh lo", "यहाँ देखें #"],
    ["https://drive.example/abc", "www.myplots.in", "myplots.com", "wa.me/919876543210", "t.me/raj", "bit.ly/3abc"],
  ),
  "Are you on WhatsApp?",
  "whatsapp karo",
  "Ping me on whats app",
  "व्हाट्सएप पर बात करते हैं",
  "Message me on Telegram",
  "my insta id raj_plots",
  "Instagram: raj.plots",
  "facebook par search karo raj plots",
  "add me @rajplots",
];

const UNLISTED = [
  ...mix(
    [
      "I have another # which is not on this site",
      "I have one more #, not listed here",
      "There is another # nearby, not posted yet",
      "We also have other # off market",
      "mere paas ek aur # hai jo site par nahi hai",
      "ek aur # hai, yahan nahi dala, listing nahi",
      "dusra # bhi hai, app par nahi",
    ],
    ["plot", "flat", "house", "property", "shop"],
  ),
  ...mix(
    ["मेरे पास एक और # है जो साइट पर नहीं है", "दूसरा # भी है, यहाँ नहीं डाला", "एक और # है जो लिस्ट नहीं किया"],
    ["प्लॉट", "फ्लैट", "मकान", "घर", "दुकान"],
  ),
];

const LEAVING = [
  "Let us deal outside this site",
  "We can settle it outside the app",
  "Better to talk outside the website and save brokerage",
  "Pay me directly without the site",
  "Leave this app, we talk in person",
  "site ke bahar deal karte hain",
  "app se bahar baat karo",
  "साइट के बाहर सौदा करते हैं",
  "Please share your number",
  "send me your phone number",
  "give your mobile no",
  "Can you share your contact number?",
  "apna number do",
  "aapka number bhejo",
  "apna mobile number dedo",
  "अपना नंबर दीजिए",
  "अपना मोबाइल नंबर भेजो",
  "मेरा नंबर लिख लो",
];

const HONEST = [
  ...mix(
    [
      "The price is #",
      "Can you do #?",
      "# final, not less",
      "Last price # batao",
      "# mein doge?",
      "आखिरी कीमत # है",
      "# से कम नहीं होगा",
      "I can pay # now and the rest on registry",
    ],
    [
      "45 lakh",
      "4500000",
      "45,00,000",
      "₹75,00,00,000",
      "Rs 65 lakh",
      "1.2 crore",
      "8500000",
      "9500000",
      "₹98,76,500",
      "६५ लाख",
      "7000000",
      "62.5 lakh",
    ],
  ),
  ...mix(
    ["The area is #", "# hai kya?", "क्षेत्रफल # है", "Is it # built up?", "size # confirm karo"],
    [
      "1200 sq ft",
      "2400 sqft",
      "30x40",
      "30 x 40 feet",
      "5 acre",
      "0.405 hectare",
      "1,450 sq ft",
      "60*40",
      "१२०० वर्ग फुट",
      "8 decimal",
    ],
  ),
  ...mix(
    ["Khasra number # hai", "खसरा नंबर # है", "The khasra is #", "Is the khasra # clear?"],
    ["48/1", "123/4/2", "1045/12", "912/3", "76/2, 76/3, 77/1", "६४/२"],
  ),
  ...mix(
    ["The PIN code is #", "पिन कोड # है", "It is in Raipur #", "pin # hai"],
    ["492001", "492 099", "490020", "495001", "४९२००१"],
  ),
  ...mix(
    [
      "Can we meet at #?",
      "I will come at #",
      "# baje aaunga",
      "क्या # बजे मिल सकते हैं?",
      "Visit on Sunday #",
      "कल # बजे देखने आऊँगा",
    ],
    ["11", "11:30", "10 to 12", "5.30", "9", "4-5", "6 pm", "१०"],
  ),
  ...mix(
    ["The date is #", "possession #", "रजिस्ट्री # को है", "I am free on #"],
    ["12/01/2027", "2027-01-12", "12-01-2027", "12 Jan 2027", "31.12.2026", "15/8"],
  ),
  ...mix(
    [
      "Flat number # on the third floor",
      "house no # hai",
      "Survey no #",
      "मकान नंबर # है",
      "RERA number PCGRERA#",
      "ULPIN is 12AB#",
    ],
    ["302", "B-1204", "48", "7/12", "240518"],
  ),
  "Is it still available? I would like to see it.",
  "क्या यह अभी उपलब्ध है? मैं इसे देखना चाहता हूँ।",
  "Is there parking outside the site?",
  "The road outside the site is 30 feet wide",
  "Is the site east facing?",
  "Do you have another photo of the kitchen?",
  "Send me more photos please",
  "aur photo bhejo",
  "Is there another road to the plot?",
  "Another buyer is coming on Sunday",
  "ek aur sawaal hai",
  "दूसरी मंज़िल पर है क्या?",
  "Is the other flat on this floor occupied?",
  "Can I share the listing with my wife?",
  "How many floors, 2 or 3?",
  "2 bhk or 3 bhk?",
  "Water supply is 24 hours, 7 days",
  "Loan from SBI is possible, EMI 45000",
  "The rent is 12000 and deposit 24000",
  "किराया 12000 और जमा 24000",
  "Maintenance is 2500 per month, 30 days notice",
  "Built in 2015, 1450 sq ft, price 4500000",
  "81.62961, 21.25141 is the place",
  "Can you give me the registry number?",
  "Tell me the khasra number please",
  "खसरा नंबर बताइए",
  "apna rate batao",
  "Thanks, see you at 11.",
  "I saw it on Facebook first",
  "Please correct the listing, the number of rooms is 4",
];

const wrong = (texts: string[], held: boolean) => texts.filter((text) => (holdReason(text) !== null) !== held);

test("there are at least 500 labelled messages", () => {
  const all = [...CONTACT, ...UNLISTED, ...LEAVING, ...HONEST];
  expect(new Set(all).size).toBeGreaterThanOrEqual(500);
});

test("contacts and ways off the site are held", () => {
  expect(wrong(CONTACT, true)).toEqual([]);
  expect(wrong(UNLISTED, true)).toEqual([]);
  expect(wrong(LEAVING, true)).toEqual([]);
});

test("prices, areas, khasra numbers, PIN codes and times are delivered", () => {
  expect(wrong(HONEST, false)).toEqual([]);
});

test("a number split over several messages is found", () => {
  expect(holdReason("43210", ["98765"])).toBe("split_number");
  expect(holdReason("and 210", ["my no is 987", "then 6543"])).toBe("split_number");
  expect(holdReason("43210", ["98765", "Is it clear?"])).toBe("split_number");
  expect(holdReason("तीन दो एक शून्य", ["98765", "4"])).toBe("split_number");
  expect(holdReason("6500000", ["800"])).toBeNull();
  // Numbered messages of one person are not parts of a number.
  expect(holdReason("block 76543", ["flat 9", "tower 8765"])).toBeNull();
  expect(holdReason("1200", ["48/1"])).toBeNull();
  expect(holdReason("11", ["492001"])).toBeNull();
});

test("a link to this site is allowed, and one that only looks like it is not", () => {
  expect(holdReason("Look at http://localhost:4310/en/property/1")).toBeNull();
  expect(holdReason("http://localhost:4310.example.com/x")).toBe("contact");
  expect(holdReason("http://localhost:4310@example.com/x")).toBe("contact");
});

test("a file name with a number is replaced, and an ordinary one stays", () => {
  expect(fileName("Call 98765 43210.pdf")).toBe("file.pdf");
  expect(fileName("registry.pdf")).toBe("registry.pdf");
});

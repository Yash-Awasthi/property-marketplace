interface Tab {
  name: [string, string];
  /** Reached from another page, not from the row of tabs. */
  within?: "office" | "offers";
  /** Has a page for one of its entries. */
  one?: boolean;
}

export const TABS: Record<string, Tab> = {
  "": { name: ["Notices", "सूचनाएँ"] },
  offers: { name: ["My offers", "मेरे प्रस्ताव"], one: true },
  claim: { name: ["My property", "मेरी संपत्ति"], within: "offers", one: true },
  messages: { name: ["Messages", "संदेश"], one: true },
  leads: { name: ["Enquiries", "पूछताछ"] },
  visits: { name: ["Visits", "विज़िट"] },
  deals: { name: ["Deals", "सौदे"] },
  saved: { name: ["Saved", "सहेजी हुई"] },
  requests: { name: ["Broker requests", "ब्रोकर के अनुरोध"] },
  reports: { name: ["Reports", "शिकायतें"], one: true },
  places: { name: ["Places of listings", "लिस्टिंग की जगहें"] },
  business: { name: ["Advertise a business", "व्यवसाय का विज्ञापन"] },
  care: { name: ["Customer care", "ग्राहक सेवा"], one: true },
  experts: { name: ["Lawyers and surveyors", "वकील और सर्वेयर"] },
  payments: { name: ["Plans and payments", "प्लान और भुगतान"] },
  office: { name: ["Office", "दफ़्तर"] },
  import: { name: ["Many listings at once", "एक साथ कई प्रस्ताव"], within: "office", one: true },
  partners: { name: ["Own programs", "अपने प्रोग्राम"], within: "office" },
  settings: { name: ["Settings", "सेटिंग"] },
};

/** The tab of an address under /account, or nothing when there is no such page. */
export function tabOf(path: string[]): Tab | undefined {
  const [name = "", id = ""] = path;
  const tab = Object.hasOwn(TABS, name) ? TABS[name] : undefined;
  return path.length > 2 || (id && !tab?.one) ? undefined : tab;
}

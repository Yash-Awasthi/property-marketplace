import type { IconName } from "@/components/icon-names";

interface Tab {
  name: [string, string];
  icon: IconName;
  /** Reached from another page, not from the row of tabs. */
  within?: "office" | "offers";
  /** Has a page for one of its entries. */
  one?: boolean;
}

export const TABS: Record<string, Tab> = {
  "": { icon: "bell", name: ["Notices", "सूचनाएँ"] },
  offers: { icon: "house", name: ["My offers", "मेरे प्रस्ताव"], one: true },
  claim: { icon: "key", name: ["My property", "मेरी संपत्ति"], within: "offers", one: true },
  messages: { icon: "chats-circle", name: ["Messages", "संदेश"], one: true },
  leads: { icon: "chat-circle", name: ["Enquiries", "पूछताछ"] },
  visits: { icon: "calendar-check", name: ["Visits", "विज़िट"] },
  deals: { icon: "handshake", name: ["Deals", "सौदे"] },
  saved: { icon: "heart", name: ["Saved", "सहेजी हुई"] },
  requests: { icon: "identification-card", name: ["Broker requests", "ब्रोकर के अनुरोध"] },
  reports: { icon: "flag", name: ["Reports", "शिकायतें"], one: true },
  places: { icon: "map-pin", name: ["Places of listings", "लिस्टिंग की जगहें"] },
  business: { icon: "megaphone", name: ["Advertise a business", "व्यवसाय का विज्ञापन"] },
  care: { icon: "question", name: ["Customer care", "ग्राहक सेवा"], one: true },
  experts: { icon: "scales", name: ["Lawyers and surveyors", "वकील और सर्वेयर"] },
  payments: { icon: "receipt", name: ["Payments", "भुगतान"] },
  office: { icon: "briefcase", name: ["Office", "दफ़्तर"] },
  import: { icon: "table", name: ["Many listings at once", "एक साथ कई प्रस्ताव"], within: "office", one: true },
  partners: { icon: "link-break", name: ["Own programs", "अपने प्रोग्राम"], within: "office" },
  settings: { icon: "gear", name: ["Settings", "सेटिंग"] },
};

/** The tab of an address under /account, or nothing when there is no such page. */
/** The file of a tab where it is not called like the tab: for the list, and for one entry of it. */
const FILES: Record<string, [string, string?]> = {
  "": ["notices"],
  offers: ["offers", "offer"],
  claim: ["offers", "claim"],
  messages: ["messages", "chat"],
  office: ["team"],
  import: ["bulk"],
};
/** Named to the browser with the page, so that it does not find out late (lib/send-page.ts). */
export function fileOf(name: string, id: string): string {
  const [list, one] = FILES[name] ?? [name];
  return `app/[lang]/account/sections/${(id && one) || list}.tsx`;
}

export function tabOf(path: string[]): Tab | undefined {
  const [name = "", id = ""] = path;
  const tab = Object.hasOwn(TABS, name) ? TABS[name] : undefined;
  return path.length > 2 || (id && !tab?.one) ? undefined : tab;
}

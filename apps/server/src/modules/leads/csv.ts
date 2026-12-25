/** The enquiries as a file for a spreadsheet: no phone numbers, emails or words of a chat. */
import type { Lead } from "./list.ts";

type Both = [string, string];

const HEAD: Both[] = [
  ["Buyer", "खरीदार"],
  ["Property", "संपत्ति"],
  ["State", "स्थिति"],
  ["Reason for closing", "बंद करने का कारण"],
  ["Waits for us", "हमारे जवाब का इंतज़ार"],
  ["Responsible", "ज़िम्मेदार"],
  ["First contact", "पहला संपर्क"],
  ["Last message", "आखिरी संदेश"],
];

const WORDS: Record<string, Both> = {
  new: ["New", "नई"],
  answered: ["Answered", "जवाब दिया"],
  visit: ["Visit", "विज़िट"],
  price: ["Talking about price", "कीमत पर बात"],
  closed: ["Closed", "बंद"],
  sold: ["Sold", "बिक गई"],
  let: ["Let", "किराए पर गई"],
  not_interested: ["Not interested", "रुचि नहीं"],
  no_answer: ["No answer", "जवाब नहीं आया"],
  other: ["Other", "अन्य"],
  yes: ["Yes", "हाँ"],
  no: ["No", "नहीं"],
};

/** A name or an address is typed by people, who sometimes put their number in it. */
const scrub = (text: string) => text.replace(/\S+@\S+\.\S+/g, "...").replace(/\+?\d(?:[\s.-]*\d){6,}/g, "...");

/** A cell that begins like a formula would run in a spreadsheet. */
const cell = (value: string) => `"${(/^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

/** India has one time zone and no summer time. */
const INDIA = 5.5 * 3_600_000;

export function csv(leads: Lead[], lang: string): string {
  const at = lang === "hi" ? 1 : 0;
  const word = (key: string | null) => (key ? (WORDS[key]?.[at] ?? key) : "");
  const date = (value: Date | null) => (value ? new Date(value.getTime() + INDIA).toISOString().slice(0, 10) : "");
  const rows = leads.map((lead) => [
    scrub(lead.buyerName),
    scrub(lead.typedAddress),
    word(lead.state),
    word(lead.closedReason),
    word(lead.waits ? "yes" : "no"),
    scrub(lead.sellerName),
    date(lead.firstAt),
    date(lead.lastMessageAt),
  ]);
  const lines = [HEAD.map((name) => name[at]!), ...rows].map((row) => row.map(cell).join(","));
  // The mark at the start makes a spreadsheet read Hindi.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

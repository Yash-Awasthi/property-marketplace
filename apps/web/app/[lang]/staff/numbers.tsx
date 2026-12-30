"use client";

import { useState } from "react";
import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";

interface Item {
  month: string;
  figure: string;
  city: string;
  type: string;
  value: number;
}

type Pick = ReturnType<typeof pick>;
/** Each number with its name and its one meaning. */
const meanings = (t: Pick): [key: string, name: string, meaning: string][] => [
  [
    "offers",
    t("Listings published", "प्रकाशित लिस्टिंग"),
    t("Listings that became public in the month.", "इस महीने जो लिस्टिंग सबको दिखने लगीं।"),
  ],
  [
    "hours_to_publish",
    t("Hours to publish", "प्रकाशन तक के घंटे"),
    t(
      "The middle time from starting a listing to its first day in public.",
      "लिस्टिंग शुरू करने से सबको दिखने तक का बीच का समय।",
    ),
  ],
  ["contacts", t("Contacts", "संपर्क"), t("Chats that buyers began in the month.", "इस महीने खरीदारों ने जो बातचीत शुरू की।")],
  [
    "hours_to_answer",
    t("Hours to an answer", "जवाब तक के घंटे"),
    t(
      "The middle time from the start of a chat to the first answer of the seller. Chats without an answer are not in it.",
      "बातचीत शुरू होने से विक्रेता के पहले जवाब तक का बीच का समय। बिना जवाब वाली बातचीत इसमें नहीं है।",
    ),
  ],
  [
    "answered_in_a_day",
    t("Answered in a day, %", "एक दिन में जवाब, %"),
    t(
      "Of 100 chats begun in the month, how many had an answer within 24 hours.",
      "इस महीने शुरू हुई 100 बातचीत में से कितनों को 24 घंटे में जवाब मिला।",
    ),
  ],
  [
    "answers_to_visits",
    t("Visits after an answer, %", "जवाब के बाद विज़िट, %"),
    t(
      "Of 100 chats with an answer, in how many a visit was proposed.",
      "जवाब वाली 100 बातचीत में से कितनों में विज़िट तय करने का प्रस्ताव आया।",
    ),
  ],
  [
    "reports",
    t("Reports", "शिकायतें"),
    t(
      "Reports about listings that came in the month, also those we did not agree with.",
      "इस महीने लिस्टिंग पर आई शिकायतें, वे भी जिनसे हम सहमत नहीं हुए।",
    ),
  ],
  ["refunds", t("Refunds", "रिफ़ंड"), t("Refunds begun in the month.", "इस महीने शुरू हुए रिफ़ंड।")],
  [
    "refunded_rupees",
    t("Refunded, ₹", "लौटाई रकम, ₹"),
    t("The sum of the refunds begun in the month.", "इस महीने शुरू हुए रिफ़ंड की कुल रकम।"),
  ],
  [
    "checks_by_people",
    t("Checks by people", "लोगों की जाँचें"),
    t(
      "Identity and registration checks that a reviewer decided. Times the pay for one, this is their cost.",
      "पहचान और पंजीकरण की जाँचें जो जाँचकर्ता ने तय कीं। एक जाँच के ख़र्च से गुणा करने पर इनकी लागत मिलती है।",
    ),
  ],
  [
    "checks_by_supplier",
    t("Checks by a company", "कंपनी की जाँचें"),
    t(
      "Checks that no person decided. Times the price of one, this is their cost.",
      "जाँचें जो किसी व्यक्ति ने तय नहीं कीं। एक के दाम से गुणा करने पर इनकी लागत मिलती है।",
    ),
  ],
  [
    "hours_to_check",
    t("Hours to check", "जाँच के घंटे"),
    t("The middle time from sending a paper to the decision.", "काग़ज़ भेजने से फ़ैसले तक का बीच का समय।"),
  ],
];

export function Numbers({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Item[]; least: number }>("/staff/figures");
  const [chosen, setPart] = useState("|");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const partOf = (item: Item) => `${item.city}|${item.type}`;
  const months = [...new Set(data.items.map((item) => item.month))].slice(0, 6);
  const parts = [...new Set(data.items.map(partOf))].sort();
  // The whole site can be missing when too few people were counted.
  const part = parts.includes(chosen) ? chosen : (parts[0] ?? chosen);
  const values = new Map(
    data.items.filter((item) => partOf(item) === part).map((item) => [`${item.figure} ${item.month}`, item.value]),
  );
  const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
  const monthName = (month: string) =>
    new Date(`${month}-15`).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { month: "short", year: "numeric" });
  return (
    <>
      <p className={ui.help}>
        {t(
          `Each month is counted once, three days after it ends. A dash means fewer than ${data.least} people, or too few beside it.`,
          `हर महीना ख़त्म होने के तीन दिन बाद एक बार गिना जाता है। डैश का मतलब है ${data.least} से कम लोग, या पास के हिस्से में बहुत कम लोग।`,
        )}
      </p>
      {months.length === 0 ? (
        <p>{t("No month has enough people yet.", "अभी किसी महीने में पर्याप्त लोग नहीं हैं।")}</p>
      ) : (
        <>
          <label className={ui.row}>
            {t("For", "किसके लिए")}{" "}
            <select value={part} onChange={(event) => setPart(event.target.value)}>
              {parts.map((key) => {
                const [city, type] = key.split("|") as [string, string];
                return (
                  <option key={key} value={key}>
                    {city || (type ? typeName(lang, type) : t("Everything", "सब कुछ"))}
                  </option>
                );
              })}
            </select>
          </label>
          <div className={ui.fit}>
            <table className={ui.table} data-stack>
              <thead>
                <tr>
                  <th scope="col">{t("Figure", "आँकड़ा")}</th>
                  {months.map((month) => (
                    <th key={month} scope="col">
                      {monthName(month)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {meanings(t).map(([key, name, meaning]) => (
                  <tr key={key}>
                    <th scope="row">
                      {name}
                      <br />
                      <small>{meaning}</small>
                    </th>
                    {months.map((month) => {
                      const value = values.get(`${key} ${month}`);
                      return (
                        <td key={month} data-label={monthName(month)}>
                          {value === undefined ? "–" : number.format(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

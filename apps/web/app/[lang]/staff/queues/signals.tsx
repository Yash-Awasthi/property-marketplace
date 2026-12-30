"use client";

import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { day, money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export const signalName = (lang: Language, kind: string) => {
  const t = pick(lang);
  const what: Record<string, string> = {
    odd_price: t("Price far from the usual one", "कीमत सामान्य से बहुत अलग"),
    same_message: t("The same message to many people", "एक ही संदेश कई लोगों को"),
    same_number: t("One registration number on two accounts", "दो खातों पर एक ही पंजीकरण नंबर"),
    same_paper: t("One paper on two accounts", "दो खातों पर एक ही कागज़"),
    far_area: t("A colony name used far from that colony", "कॉलोनी का नाम उस कॉलोनी से दूर इस्तेमाल हुआ"),
    price_jump: t("Large step of an approved price", "मंज़ूर कीमत में बड़ा बदलाव"),
    deal_disputed: t(
      "A buyer says it is theirs, the seller still offers it",
      "खरीदार कहता है कि संपत्ति उसकी है, विक्रेता अब भी दिखा रहा है",
    ),
    contact_sharing: t("Several messages with contacts or outside deals", "संपर्क या बाहर के सौदों वाले कई संदेश"),
    false_sales: t("Owners denied several sales it reported", "बताई गई कई बिक्रियों को मालिकों ने गलत बताया"),
    linked_accounts: t("Two accounts that may be one person", "दो खाते जो शायद एक ही व्यक्ति के हैं"),
  };
  return what[kind] ?? kind;
};

const reasonName = (lang: Language, why: string) => {
  const t = pick(lang);
  const names: Record<string, string> = {
    identity: t("the same identity card", "एक ही पहचान पत्र"),
    paper: t("the same paper", "एक ही काग़ज़"),
    picture: t("the same picture on other properties", "दूसरी संपत्तियों पर वही तस्वीर"),
    text: t("the same text on other properties", "दूसरी संपत्तियों पर वही विवरण"),
    contact: t("the same owner's contact on other properties", "दूसरी संपत्तियों पर मालिक का वही संपर्क"),
    device: t("the same device and network", "एक ही डिवाइस और नेटवर्क"),
  };
  return names[why] ?? why;
};

interface Review {
  kinds: { kind: string; raised: number; decided: number; wrong: number }[];
  reasons: { reason: string; decided: number; wrong: number }[];
  groups: { grouping: string; name: string; accounts: number; hit: number; wrong: number }[];
  last: { recordedAt: string; reason: string | null } | null;
  due: boolean;
}

/** Every three months: how often the signals were wrong, and whether one group of people is hit more often. */
export function SignalReview({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Review>("/staff/signals/review");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
  const groupName: Record<string, string> = {
    en: t("English", "अंग्रेज़ी"),
    hi: t("Hindi", "हिंदी"),
    owner: t("Owners", "मालिक"),
    broker: t("Brokers", "ब्रोकर"),
    builder: t("Builders", "बिल्डर"),
  };
  const table = (head: string[], rows: (string | number)[][]) => (
    <div className={ui.fit}>
      <table className={ui.table} data-stack>
        <thead>
          <tr>
            {head.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, ...cells]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {cells.map((cell, at) => (
                <td key={head[at + 1]} data-label={head[at + 1]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <p role={data.due ? "alert" : undefined}>
        {data.due
          ? t(
              "A look is due: the last one was more than three months ago.",
              "देखने का समय है: पिछली बार तीन महीने से पहले देखा गया था।",
            )
          : `${t("Last looked at", "पिछली बार देखा")} ${day(data.last!.recordedAt, lang)}`}
      </p>
      <h3>{t("Signals of the last three months", "पिछले तीन महीने के संकेत")}</h3>
      {table(
        [t("Signal", "संकेत"), t("Raised", "उठे"), t("Decided", "तय हुए"), t("Wrong", "गलत")],
        data.kinds.map((row) => [signalName(lang, row.kind), row.raised, row.decided, percent(row.wrong, row.decided)]),
      )}
      <h3>{t("What linked accounts had in common", "जुड़े खातों में क्या एक जैसा था")}</h3>
      {table(
        [t("In common", "क्या एक जैसा है"), t("Decided", "तय हुए"), t("Wrong", "गलत")],
        data.reasons.map((row) => [reasonName(lang, row.reason), row.decided, percent(row.wrong, row.decided)]),
      )}
      <h3>{t("Who is hit more often", "किस पर ज़्यादा संकेत आते हैं")}</h3>
      {table(
        [t("Sellers", "विक्रेता"), t("Accounts", "खाते"), t("With a signal", "संकेत वाले"), t("Wrongly", "गलत संकेत वाले")],
        data.groups.map((row) => [
          groupName[row.name] ?? row.name,
          row.accounts,
          percent(row.hit, row.accounts),
          percent(row.wrong, row.accounts),
        ]),
      )}
      <Decide
        lang={lang}
        path="/staff/signals/review"
        done={reload}
        reasonLabel={t("What you found and what will change", "आपने क्या पाया और क्या बदलेगा")}
        choices={[{ label: t("Looked at", "देख लिया"), body: {} }]}
      />
    </>
  );
}

export function SignalRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>{signalName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Person", "व्यक्ति"), `${row.name}, ${row.accountId}`],
          [t("Price", "कीमत"), row.details.pricePaise && money(row.details.pricePaise, lang)],
          [t("Approved price", "मंज़ूर कीमत"), row.details.fromPaise && money(row.details.fromPaise, lang)],
          [t("Usual price", "सामान्य कीमत"), row.details.usualPaise && money(row.details.usualPaise, lang)],
          [t("Chats in a day", "एक दिन में बातचीत"), row.details.chats],
          [t("Messages kept back", "रोके गए संदेश"), row.details.messages],
          [t("Other accounts", "दूसरे खाते"), row.details.others?.join(", ")],
          [t("In common", "क्या एक जैसा है"), row.details.reasons?.map((why: string) => reasonName(lang, why)).join(", ")],
          [t("Score, of 100", "अंक, 100 में से"), row.score],
        ]}
      />
      <p className={ui.help}>
        {t(
          "An honest person can look like this too: a family shares a phone, a helper sends the papers of two people. To act, use People or the offer’s own page.",
          "ईमानदार व्यक्ति भी ऐसा दिख सकता है: परिवार में एक फ़ोन होता है, कोई मददगार दो लोगों के काग़ज़ भेजता है। कार्रवाई के लिए लोग या प्रस्ताव का पेज इस्तेमाल करें।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/signals/${row.id}/decision`}
        done={done}
        reasonLabel={t("What you found", "आपने क्या पाया")}
        choices={[
          { label: t("Looked at", "देख लिया"), body: {} },
          { label: t("The signal was wrong", "संकेत गलत था"), body: { wrong: true } },
        ]}
      />
    </>
  );
}

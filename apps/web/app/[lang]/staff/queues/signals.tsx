"use client";

import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export function SignalRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const what: Record<string, string> = {
    odd_price: t("Price far from the usual one", "कीमत सामान्य से बहुत अलग"),
    same_message: t("The same message to many people", "एक ही संदेश कई लोगों को"),
    same_number: t("One registration number on two accounts", "दो खातों पर एक ही पंजीकरण नंबर"),
    same_paper: t("One paper on two accounts", "दो खातों पर एक ही कागज़"),
  };
  return (
    <>
      <h2>{what[row.kind] ?? row.kind}</h2>
      <Facts
        rows={[
          [t("Person", "व्यक्ति"), `${row.name}, ${row.accountId}`],
          [t("Price", "कीमत"), row.details.pricePaise && money(row.details.pricePaise, lang)],
          [t("Usual price", "सामान्य कीमत"), row.details.usualPaise && money(row.details.usualPaise, lang)],
          [t("Chats in a day", "एक दिन में बातचीत"), row.details.chats],
          [t("Other accounts", "दूसरे खाते"), row.details.others?.join(", ")],
        ]}
      />
      <p className={ui.help}>
        {t(
          "An honest person can look like this too. To act, use People or the offer’s own page.",
          "ईमानदार व्यक्ति भी ऐसा दिख सकता है। कार्रवाई के लिए लोग या प्रस्ताव का पेज इस्तेमाल करें।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/signals/${row.id}/decision`}
        done={done}
        reasonLabel={t("What you found", "आपने क्या पाया")}
        choices={[{ label: t("Looked at", "देख लिया"), body: {} }]}
      />
    </>
  );
}

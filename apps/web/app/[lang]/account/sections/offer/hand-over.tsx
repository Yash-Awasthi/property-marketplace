"use client";

import { useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SellerOffer } from "./why";

interface Office {
  office: { name: string } | null;
  me?: { id: string; role: string };
  members?: { id: string; name: string; role: string; mayList: boolean; mayChat: boolean; checked: boolean }[];
}

/** Shown for a listing of an office: who is responsible, and who else could be. */
export function HandOver({ lang, offer, reload }: { lang: Language; offer: SellerOffer; reload: () => void }) {
  const t = pick(lang);
  const { data } = useLoad<Office>("/office");
  const [to, setTo] = useState("");
  const { busy, error, run } = useAction();
  if (!data?.office || !data.me || !data.members) return null;
  const { me } = data;
  const next = data.members.filter(
    (row) => row.id !== offer.sellerId && row.checked && (row.role !== "member" || (row.mayList && row.mayChat)),
  );
  const mayGive = me.role !== "member" || me.id === offer.sellerId;
  return (
    <section className={ui.section} id="office">
      <h2>{data.office.name}</h2>
      <p>
        {t(
          `${offer.sellerName} is responsible for this listing and its chats.`,
          `इस प्रस्ताव और इसकी बातचीत की ज़िम्मेदारी ${offer.sellerName} की है।`,
        )}
      </p>
      {mayGive && next.length > 0 && (
        <div className={ui.stack}>
          <Problem error={error} lang={lang} />
          <Field label={t("Hand over to", "किसे सौंपें")} fault={error?.fields?.to}>
            {(field) => (
              <select {...field} className={ui.input} value={to} onChange={(event) => setTo(event.target.value)}>
                <option value="">{t("Choose a colleague", "सहकर्मी चुनें")}</option>
                {next.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy || !to}
              onClick={() =>
                run(async () => {
                  await api(`/offers/${offer.id}/hand-over`, { method: "POST", body: { to } });
                  setTo("");
                  reload();
                })
              }
            >
              {t("Hand over", "सौंपें")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

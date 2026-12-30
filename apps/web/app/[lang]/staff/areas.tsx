"use client";

import { useState } from "react";
import { Field, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "./decide";

interface Area {
  id: string;
  nameEn: string;
  nameHi: string | null;
  aliases: string[];
  learned: boolean;
  cityId: string;
  cityEn: string;
  properties: number;
}

interface Miss {
  said: string;
  rest: string | null;
  times: number;
  last: string;
  city: string | null;
}

/** Joins two spellings of one colony, or takes a wrong name out of one. Nobody types a list of colonies. */
function AreaRow({ lang, area, others, done }: { lang: Language; area: Area; others: Area[]; done: () => void }) {
  const t = pick(lang);
  const [into, setInto] = useState("");
  const [name, setName] = useState("");
  return (
    <details>
      <summary>
        {area.nameEn}
        {area.nameHi && ` (${area.nameHi})`}, {area.cityEn}: {area.properties}{" "}
        {area.properties === 1 ? t("property", "संपत्ति") : t("properties", "संपत्तियाँ")}
      </summary>
      {area.aliases.length > 0 && (
        <p>
          {t("Also written", "ऐसे भी लिखा गया")}: {area.aliases.join(", ")}
        </p>
      )}
      {area.learned && others.length > 0 && (
        <>
          <Field label={t("Is the same colony as", "यही कॉलोनी है")}>
            {(field) => (
              <select {...field} value={into} onChange={(event) => setInto(event.target.value)}>
                <option value="">{t("Choose", "चुनें")}</option>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.nameEn}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Decide
            lang={lang}
            path={`/staff/areas/${area.id}/join`}
            choices={[{ label: t("Join them", "दोनों को जोड़ें"), body: { into }, disabled: !into }]}
            done={done}
          />
        </>
      )}
      {area.aliases.length > 0 && (
        <>
          <Field label={t("Is another colony", "यह दूसरी कॉलोनी है")}>
            {(field) => (
              <select {...field} value={name} onChange={(event) => setName(event.target.value)}>
                <option value="">{t("Choose", "चुनें")}</option>
                {area.aliases.map((alias) => (
                  <option key={alias}>{alias}</option>
                ))}
              </select>
            )}
          </Field>
          <Decide
            lang={lang}
            path={`/staff/areas/${area.id}/separate`}
            choices={[{ label: t("Separate it", "अलग करें"), body: { name }, disabled: !name }]}
            done={done}
          />
        </>
      )}
    </details>
  );
}

export function Areas({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Area[] }>("/staff/areas");
  const { data: misses, error: missFault, reload: again } = useLoad<{ items: Miss[] }>("/staff/search-misses");
  return (
    <>
      <section className={ui.section}>
        <h2>{t("Colonies learned from listings", "लिस्टिंग से सीखी गई कॉलोनियाँ")}</h2>
        <p className={ui.help}>
          {t(
            "Three sellers who use a name near each other make a colony. Join or separate only what the rules got wrong.",
            "पास-पास के तीन विक्रेता एक ही नाम लिखें तो कॉलोनी बनती है। केवल वही जोड़ें या अलग करें जो नियमों ने गलत किया।",
          )}
        </p>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && <p>{t("None yet.", "अभी कोई नहीं।")}</p>}
        {data?.items.map((area) => (
          <AreaRow
            key={area.id}
            lang={lang}
            area={area}
            others={data.items.filter((other) => other.id !== area.id && other.cityId === area.cityId)}
            done={reload}
          />
        ))}
      </section>
      <section className={ui.section}>
        <h2>{t("Searches we did not understand", "जो खोजें हम नहीं समझे")}</h2>
        <p className={ui.help}>
          {t(
            "Kept for 90 days, without the person and without long numbers.",
            "90 दिन तक रखी जाती हैं, व्यक्ति और लंबे नंबरों के बिना।",
          )}
        </p>
        {!misses && <Waiting error={missFault} lang={lang} retry={again} />}
        {misses?.items.length === 0 && <p>{t("None yet.", "अभी कोई नहीं।")}</p>}
        <ul>
          {misses?.items.map((miss) => (
            <li key={miss.said}>
              “{miss.said}”{miss.city && `, ${miss.city}`}: {miss.times} ×
              {miss.rest && miss.rest !== miss.said && `, ${t("not understood", "समझ नहीं आया")}: “${miss.rest}”`}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

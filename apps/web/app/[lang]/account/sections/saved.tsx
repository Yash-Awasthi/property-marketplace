"use client";

import { useEffect, useState } from "react";
import { Badge, Problem, Waiting } from "@/components/forms";
import { Icon } from "@/components/icon";
import { keepOffline } from "@/components/offline-list";
import { PropertyCard } from "@/components/property-card";
import { Recent } from "@/components/recent";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { confirmedOn } from "@/lib/compare";
import { day, money } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import { noteOf, type PriceChange, priceChanges, writeNote } from "@/lib/saved-notes";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { CompareCard } from "@/lib/types";
import type { SectionProps } from "../section";
import { useShown } from "./more";

interface SavedSearch {
  id: string;
  name: string;
  filters: Record<string, string>;
  frequency: string;
}

/** Saved prices are in paise; the search page reads rupees. */
const typed = (filters: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(filters).map(([key, value]) => [
      key,
      key === "minPrice" || key === "maxPrice" ? String(Number(value) / 100) : value,
    ]),
  );

export function Saved({ lang }: SectionProps) {
  const t = pick(lang);
  const homes = useLoad<{ items: CompareCard[] }>("/me/saved");
  const searches = useLoad<{ items: SavedSearch[] }>("/me/searches");
  const consents = useLoad<{ items: { purpose: string; given: boolean }[] }>("/me/consents");
  const { busy, error, run } = useAction();
  const shownSearches = useShown(lang, searches.data?.items);
  const shownHomes = useShown(lang, homes.data?.items);
  const saved = homes.data?.items;
  const [changes, setChanges] = useState<Record<string, PriceChange>>({});
  useEffect(() => {
    if (!saved) return;
    setChanges(priceChanges(saved));
    keepOffline(
      saved.map((home) => ({
        name: `${typeName(lang, home.type)}, ${home.typedAddress}`,
        place: (lang === "hi" && home.nameHi) || home.nameEn,
      })),
    );
  }, [saved, lang]);
  const silent =
    consents.data?.items.some((item) => item.purpose === "alerts" && !item.given) &&
    searches.data?.items.some((search) => search.frequency !== "off");
  const act = (path: string, method: "POST" | "PATCH" | "DELETE", reload: () => void, body?: object) =>
    run(async () => {
      await api(path, { method, body });
      reload();
    });
  const often: [string, string][] = [
    ["instant", t("At once", "तुरंत")],
    ["daily", t("Once a day", "दिन में एक बार")],
    ["weekly", t("Once a week", "हफ़्ते में एक बार")],
    ["off", t("Never", "कभी नहीं")],
  ];
  return (
    <>
      <h1>{t("Saved", "सहेजी हुई")}</h1>
      <Problem error={error} lang={lang} />
      <section className={ui.section}>
        <h2>{t("Searches", "खोजें")}</h2>
        {!searches.data && <Waiting error={searches.error} lang={lang} retry={searches.reload} />}
        {searches.data?.items.length === 0 && (
          <p>{t("Save a search to hear about new properties.", "नई संपत्तियों की खबर पाने के लिए कोई खोज सहेजें।")}</p>
        )}
        {silent && (
          <div className={ui.note}>
            <p>
              {t("No alerts are sent until you agree to get them.", "जब तक आप सहमति नहीं देते, कोई सूचना नहीं भेजी जाती।")}
            </p>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() => act("/me/consents", "POST", consents.reload, { purpose: "alerts", given: true })}
            >
              {t("Agree to alerts", "सूचना के लिए सहमति दें")}
            </button>
          </div>
        )}
        <ul className={ui.items}>
          {shownSearches.shown.map((search) => (
            <li key={search.id}>
              <a href={`/${lang}/search?${new URLSearchParams({ ...typed(search.filters), saved: search.id })}`}>
                <strong>{search.name}</strong>
              </a>
              <div className={ui.row}>
                <label className={ui.stack} style={{ gap: 6 }}>
                  {t("Tell me", "मुझे बताएँ")}{" "}
                  <select
                    className={ui.input}
                    value={search.frequency}
                    disabled={busy}
                    onChange={(event) =>
                      act(`/me/searches/${search.id}`, "PATCH", searches.reload, { frequency: event.target.value })
                    }
                  >
                    {often.map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={() => act(`/me/searches/${search.id}`, "DELETE", searches.reload)}
                >
                  {t("Remove", "हटाएँ")}
                  <span className={ui.hidden}> {search.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
        {shownSearches.more}
      </section>
      <section className={ui.section}>
        <h2>{t("Properties", "संपत्तियाँ")}</h2>
        {!homes.data && <Waiting error={homes.error} lang={lang} retry={homes.reload} />}
        {homes.data?.items.length === 0 && (
          <p>{t("Press “Save” on a property to keep it here.", "किसी संपत्ति को यहाँ रखने के लिए “सहेजें” दबाएँ।")}</p>
        )}
        {shownHomes.shown.map((item) => (
          <div key={item.id} className={ui.stack}>
            <PropertyCard
              id={item.id}
              lang={lang}
              href={propertyPath(lang, item)}
              type={item.type}
              address={item.typedAddress}
              place={(lang === "hi" && item.nameHi) || item.nameEn}
              areaSqft={item.areaSqft}
              bedrooms={item.bedrooms}
              prices={[
                ...(item.saleLow !== null ? [{ low: item.saleLow, high: item.saleHigh!, rent: false }] : []),
                ...(item.rentLow !== null ? [{ low: item.rentLow, high: item.rentHigh!, rent: true }] : []),
              ]}
              sellers={item.sellers}
              confirmed={confirmedOn(item)}
              frozen={item.frozen}
              photo={item.photo}
              photos={item.photos}
              photoCount={item.photoCount}
            />
            {changes[item.id] && <Changed lang={lang} change={changes[item.id]!} />}
            <div className={`${ui.row} ${ui.between}`} style={{ alignItems: "start" }}>
              <Note lang={lang} id={item.id} about={item.typedAddress} />
              <button
                type="button"
                className={`${ui.button} ${ui.danger}`}
                disabled={busy}
                onClick={() => act(`/me/saved/${item.id}`, "DELETE", homes.reload)}
              >
                {t("Remove", "हटाएँ")}
                <span className={ui.hidden}> {item.typedAddress}</span>
              </button>
            </div>
          </div>
        ))}
        {shownHomes.more}
      </section>
      <Recent lang={lang} />
    </>
  );
}

/** Words and an arrow say which way the price went, so that colour is not needed for it. */
function Changed({ lang, change }: { lang: Language; change: PriceChange }) {
  const t = pick(lang);
  const by = money(Math.abs(change.paise), lang);
  return (
    <p>
      <Badge tone={change.paise < 0 ? "good" : "wait"}>
        <Icon name={change.paise < 0 ? "arrow-down" : "arrow-up"} />
        {change.paise < 0
          ? t(`${by} lower since ${day(change.since, lang)}`, `${day(change.since, lang)} से ${by} कम`)
          : t(`${by} higher since ${day(change.since, lang)}`, `${day(change.since, lang)} से ${by} ज़्यादा`)}
      </Badge>
    </p>
  );
}

function Note({ lang, id, about }: { lang: Language; id: string; about: string }) {
  const t = pick(lang);
  const [text, setText] = useState("");
  // Only this browser has it, so the server cannot draw it.
  useEffect(() => setText(noteOf(id)), [id]);
  return (
    <details style={{ flex: "1 1 260px" }}>
      <summary style={{ paddingBlock: 11, fontWeight: 560 }}>
        <Icon name="note-pencil" /> {text ? t("Your note", "आपका नोट") : t("Write a note", "नोट लिखें")}
        <span className={ui.hidden}> {about}</span>
      </summary>
      <div className={ui.field}>
        <textarea
          aria-label={t(`Note about ${about}`, `${about} के बारे में नोट`)}
          value={text}
          maxLength={2000}
          onChange={(event) => {
            setText(event.target.value);
            writeNote(id, event.target.value);
          }}
        />
        <p className={ui.help}>
          {t("Only on this device. It goes when you sign out.", "केवल इसी डिवाइस पर। साइन आउट करने पर मिट जाता है।")}
        </p>
      </div>
    </details>
  );
}

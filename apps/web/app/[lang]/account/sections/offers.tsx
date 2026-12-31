"use client";

import { type FormEvent, useState } from "react";
import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { askedPrice, day, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName, typeName } from "@/lib/text";
import type { OwnOffer, Page } from "@/lib/types";
import styles from "../account.module.css";
import type { SectionProps } from "../section";
import { MoreButton } from "./more";
import { ResultsFold } from "./results";

interface Row {
  id: string;
  propertyId: string;
  intent: string;
  status: string;
  pricePaise: number | null;
  closedReason: string | null;
  /** Proves the property without offering it. */
  claim?: boolean;
  availabilityConfirmedAt: string | null;
  type: string;
  typedAddress: string;
  areaSqft: number;
  nameEn: string;
  nameHi: string | null;
  checksLeft: number;
  sellerId: string;
  sellerName: string;
}

const STATES = ["draft", "checking", "live", "paused", "closed", "expired", "removed"];
const DAY = 86_400_000;

/** What staff paused, only staff bring back. A confirmation of the last day is not asked again. */
const canConfirm = (offer: Row) =>
  offer.status === "paused"
    ? !offer.closedReason?.startsWith("staff:")
    : offer.status === "live" &&
      !(offer.availabilityConfirmedAt && Date.now() - Date.parse(offer.availabilityConfirmedAt) < DAY);

export function Offers({ lang }: SectionProps) {
  const t = pick(lang);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [whose, setWhose] = useState("");
  const office = useLoad<{ office: object | null }>("/office");
  const features = useLoad<{ bulkImport: boolean }>("/features");
  const query = new URLSearchParams({
    limit: "20",
    ...(whose && { whose }),
    ...(state && { state }),
    ...(q && { q }),
  }).toString();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setQ(typed.trim());
  };
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{t("My offers", "मेरे प्रस्ताव")}</h1>
        <a className={ui.button} href={`/${lang}/list`}>
          {t("List a property", "संपत्ति डालें")}
        </a>
      </div>
      {features.data?.bulkImport && (
        <p>
          <a href={`/${lang}/account/import`}>{t("Many listings at once", "एक साथ कई प्रस्ताव")}</a>
        </p>
      )}
      <div className={ui.section}>
        <search>
          <form className={styles.filters} onSubmit={submit}>
            <div className={styles.find}>
              <input
                className={ui.input}
                type="search"
                enterKeyHint="search"
                autoCorrect="off"
                spellCheck={false}
                maxLength={80}
                aria-label={t("Address or locality", "पता या इलाका")}
                placeholder={t("Address or locality", "पता या इलाका")}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  if (!event.target.value) setQ("");
                }}
              />
              <button type="submit" className={`${ui.button} ${ui.quiet}`}>
                {t("Search", "खोजें")}
              </button>
            </div>
            <select
              className={ui.input}
              aria-label={t("Which offers", "कौन से प्रस्ताव")}
              value={state}
              onChange={(event) => setState(event.target.value)}
            >
              <option value="">{t("All offers", "सभी प्रस्ताव")}</option>
              {STATES.map((key) => (
                <option key={key} value={key}>
                  {statusName(lang, key)}
                </option>
              ))}
            </select>
            {office.data?.office && (
              <select
                className={ui.input}
                aria-label={t("Whose offers", "किसके प्रस्ताव")}
                value={whose}
                onChange={(event) => setWhose(event.target.value)}
              >
                <option value="">{t("Of the office", "दफ़्तर के")}</option>
                <option value="own">{t("Only mine", "केवल मेरे")}</option>
              </select>
            )}
          </form>
        </search>
        <ResultsFold
          lang={lang}
          path="/me/results"
          label={t("Results of all listings, last 12 weeks", "सभी प्रस्तावों के नतीजे, पिछले 12 सप्ताह")}
        />
        <OfferList key={query} lang={lang} query={query} filtered={Boolean(q || state)} />
      </div>
    </>
  );
}

interface ListProps {
  lang: Language;
  query: string;
  filtered: boolean;
}

function OfferList({ lang, query, filtered }: ListProps) {
  const t = pick(lang);
  const first = useLoad<Page<Row>>(`/me/offers?${query}`);
  const [added, setAdded] = useState<Row[]>([]);
  // Undefined until a further page was asked for.
  const [next, setNext] = useState<string | null>();
  /** What a confirmation changed, on any page. */
  const [fresh, setFresh] = useState<Record<string, Partial<Row>>>({});
  const { busy, error, run } = useAction();

  if (!first.data) return <Waiting error={first.error} lang={lang} retry={first.reload} />;
  const after = next === undefined ? first.data.next : next;
  const offers = [...first.data.items, ...added].map((offer) => ({ ...offer, ...fresh[offer.id] }));
  const more = () =>
    run(async () => {
      const page = await api<Page<Row>>(`/me/offers?${query}&after=${encodeURIComponent(after!)}`);
      setAdded((old) => [...old, ...page.items]);
      setNext(page.next);
    });
  const confirm = (id: string) =>
    run(async () => {
      const { status, closedReason, availabilityConfirmedAt } = await api<OwnOffer>(
        `/offers/${id}/confirm-availability`,
        { method: "POST", body: {} },
      );
      setFresh((old) => ({ ...old, [id]: { status, closedReason, availabilityConfirmedAt } }));
    });

  return (
    <>
      {offers.length === 0 && (
        <Nothing>
          <p>
            {filtered
              ? t("No offer matches. Change the words or the filter.", "कोई प्रस्ताव नहीं मिला। शब्द या फ़िल्टर बदलें।")
              : t(
                  "You have not listed anything. One property needs about ten minutes.",
                  "आपने अभी कुछ नहीं डाला। एक संपत्ति में लगभग दस मिनट लगते हैं।",
                )}
          </p>
        </Nothing>
      )}
      <Problem error={error} lang={lang} />
      <ul className={ui.items}>
        {offers.map((offer) => (
          <li key={offer.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <a href={`/${lang}/account/offers/${offer.id}`}>
                <strong style={{ fontSize: "1.125rem" }}>
                  {typeName(lang, offer.type)}, {(lang === "hi" && offer.nameHi) || offer.nameEn}
                </strong>
              </a>
              <Badge tone={toneOf(offer.status)}>
                {offer.claim && offer.status === "draft"
                  ? t("My property, not listed", "मेरी संपत्ति, सूची में नहीं")
                  : offer.status === "closed" && offer.closedReason
                    ? statusName(lang, offer.closedReason)
                    : statusName(lang, offer.status)}
              </Badge>
            </div>
            <p>
              {offer.pricePaise
                ? `${askedPrice(offer.type, offer.pricePaise, offer.pricePaise, lang, offer.intent === "rent")}, `
                : !offer.claim && `${t("No price yet", "अभी कीमत नहीं")}, `}
              {sizeOf(offer, lang)}
            </p>
            <p className={ui.help}>
              {offer.typedAddress}
              {offer.status === "checking" &&
                offer.checksLeft > 0 &&
                t(`. ${offer.checksLeft} checks left`, `। ${offer.checksLeft} जाँचें बाकी`)}
              {offer.status === "live" &&
                offer.availabilityConfirmedAt &&
                t(
                  `. Confirmed ${day(offer.availabilityConfirmedAt, lang)}`,
                  `। पुष्टि ${day(offer.availabilityConfirmedAt, lang)}`,
                )}
            </p>
            {canConfirm(offer) && (
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => confirm(offer.id)}
              >
                {t("Still available", "अभी उपलब्ध है")}
                <span className={ui.hidden}> {offer.typedAddress}</span>
              </button>
            )}
            {offer.status !== "draft" && (
              <ResultsFold
                lang={lang}
                path={`/me/results/${offer.id}`}
                label={t("Results", "नतीजे")}
                about={offer.typedAddress}
              />
            )}
          </li>
        ))}
      </ul>
      {after && <MoreButton lang={lang} busy={busy} onClick={more} />}
    </>
  );
}

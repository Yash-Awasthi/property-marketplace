"use client";

import { useState } from "react";
import { Badge, toneOf, Waiting } from "@/components/forms";
import { Player } from "@/components/player";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { day, dayTime, money, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, roleName, statusName, typeName } from "@/lib/text";
import type { Ownership, Variant } from "@/lib/types";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { ownershipLines, PlaceMap } from "./offers";
import { passFailChoices } from "./papers";
import { signalName } from "./signals";

export interface Summary {
  id: string;
  propertyId: string;
  sellerId: string;
  seller: string;
  sellerRole: string;
  sellerSince: string;
  intent: string;
  pricePaise: number | null;
  usualPaise: number | null;
  brokeragePaise: number | null;
  description: string;
  ownership: Ownership | null;
  type: string;
  typedAddress: string;
  areaSqft: number;
  bedrooms: number | null;
  latitude: number;
  longitude: number;
  boundaryGeojson: { coordinates: [number, number][][] } | null;
  nameEn: string;
  nameHi: string | null;
  earlierPublic: number;
  earlierRemoved: number;
  upheld: number;
  deals: number;
  signals: string[];
  liveCheckAsked: string | null;
  mayAskCheck: boolean;
  captureAsked: string | null;
  captureAnsweredAt: string | null;
  capture: {
    code: string;
    sentAt: string;
    files: {
      id: string;
      kind: "photo" | "video";
      metres: number;
      accuracyM: number;
      latitude: number;
      longitude: number;
      createdAt: string;
    }[];
  } | null;
  checks: { kind: string; result: string; reason: string | null; mark: string | null }[];
  media: { id: string; kind: string; variants: Variant[]; altered: boolean; label: string | null }[];
}

/** Photos, map, price, results and history of one listing, for one decision. */
export function ListingFacts({ lang, data }: { lang: Language; data: Summary }) {
  const t = pick(lang);
  const [map, setMap] = useState(false);
  const { pricePaise: price, usualPaise: usual } = data;
  const far = price && usual ? Math.round((price / usual - 1) * 100) : null;
  const open = data.checks.filter((check) => check.result !== "passed" && check.kind !== "approval");
  return (
    <>
      <Facts
        rows={[
          [
            t("Property", "संपत्ति"),
            [typeName(lang, data.type), sizeOf(data, lang), ...(data.bedrooms ? [`${data.bedrooms} BHK`] : [])],
          ],
          [t("Address", "पता"), [data.typedAddress, (lang === "hi" && data.nameHi) || data.nameEn]],
          [
            data.intent === "sale" ? t("Price", "कीमत") : t("Rent a month", "किराया प्रति माह"),
            price === null
              ? ""
              : `${money(price, lang, true)}${far === null ? "" : t(` (${far > 0 ? "+" : ""}${far}% from the usual one here)`, ` (यहाँ की सामान्य कीमत से ${far > 0 ? "+" : ""}${far}%)`)}`,
          ],
          [
            t("Brokerage", "ब्रोकरेज"),
            data.brokeragePaise ? money(data.brokeragePaise, lang, true) : t("None", "कुछ नहीं"),
          ],
          [t("Description", "विवरण"), data.description],
          [t("The seller says", "विक्रेता का कहना"), ownershipLines(lang, data.ownership)],
          [
            t("Seller", "विक्रेता"),
            [
              data.seller,
              roleName(lang, data.sellerRole),
              t(`Since ${day(data.sellerSince, lang)}`, `${day(data.sellerSince, lang)} से सदस्य`),
            ],
          ],
          [
            t("Earlier", "पहले"),
            [
              t(`${data.earlierPublic} listings public`, `${data.earlierPublic} प्रस्ताव सार्वजनिक`),
              t(`${data.earlierRemoved} removed`, `${data.earlierRemoved} हटाए गए`),
              t(`${data.upheld} reports upheld`, `${data.upheld} शिकायतें सही`),
              t(`${data.deals} deals confirmed`, `${data.deals} सौदे पुष्ट`),
            ],
          ],
          [t("Live check asked for", "लाइव जाँच माँगी गई"), data.liveCheckAsked],
          [t("New photos asked for", "नई फ़ोटो माँगी गई"), data.captureAsked],
          [
            t("The owner answers for it", "मालिक की पुष्टि"),
            data.captureAnsweredAt && dayTime(data.captureAnsweredAt, lang),
          ],
          [t("Unusual behaviour", "असामान्य व्यवहार"), data.signals.map((kind) => signalName(lang, kind))],
        ]}
      />
      <div className={ui.row}>
        {data.media.flatMap((item) => {
          const [small] = item.variants;
          const large = item.variants.at(-1);
          return small && large
            ? [
                <a key={item.id} href={large.url} target="_blank" rel="noreferrer">
                  <img
                    src={small.url}
                    width={160}
                    height={Math.round((160 * small.height) / small.width)}
                    alt={item.label ?? checkName(lang, "media")}
                    loading="lazy"
                  />
                </a>,
              ]
            : [];
        })}
      </div>
      {data.capture && <CaptureFiles lang={lang} capture={data.capture} />}
      {open.length > 0 && (
        <ul className={ui.items}>
          {open.map((check) => (
            <li key={check.kind}>
              <div className={ui.row}>
                {checkName(lang, check.kind)}
                <Badge tone={toneOf(check.result)}>{statusName(lang, check.result)}</Badge>
                {check.reason && reasonText(lang, check.reason)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {map ? (
        <PlaceMap
          lang={lang}
          label={data.typedAddress}
          center={[data.longitude, data.latitude]}
          zoom={16}
          points={[
            { id: null, at: [data.longitude, data.latitude], label: t("Pin", "निशान") },
            ...(data.capture?.files ?? []).map((file, at) => ({
              id: null,
              at: [file.longitude, file.latitude] as [number, number],
              label: `${at + 1}`,
            })),
          ]}
        />
      ) : (
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
          {t("Show the map", "नक्शा दिखाएँ")}
        </button>
      )}
    </>
  );
}

/** What was made at the property, with the distance of each from the pin. */
function CaptureFiles({ lang, capture }: { lang: Language; capture: NonNullable<Summary["capture"]> }) {
  const t = pick(lang);
  return (
    <section>
      <h3>{checkName(lang, "capture")}</h3>
      <p>
        {t("Number to be said in the video:", "वीडियो में बोला जाने वाला नंबर:")} <strong>{capture.code}</strong>
      </p>
      <div className={ui.row}>
        {capture.files.map((file, at) => {
          const url = `/v1/staff/capture-files/${file.id}`;
          const where = t(
            `${at + 1}: ${file.metres} m from the pin, exact to ${Math.round(file.accuracyM)} m`,
            `${at + 1}: निशान से ${file.metres} मी, ${Math.round(file.accuracyM)} मी तक सटीक`,
          );
          return (
            <figure key={file.id}>
              {file.kind === "video" ? (
                // biome-ignore lint/a11y/useMediaCaption: evidence for staff, nothing was written down
                <Player lang={lang} src={url} width={240} preload="none" />
              ) : (
                <a href={url} target="_blank" rel="noreferrer">
                  <img src={url} width={160} alt={where} loading="lazy" />
                </a>
              )}
              <figcaption className={ui.help}>
                {where}, {dayTime(file.createdAt, lang)}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}

interface Unit {
  offerId: string;
  typedAddress: string;
  type: string;
  intent: "sale" | "rent";
  pricePaise: number;
  areaSqft: number;
  bedrooms: number | null;
  photos: number;
  photo: Variant[] | null;
  open: string[];
  mark: string | null;
}

/** All listings of one uploaded file that wait, for one yes. Those that still lack something cannot be chosen. */
function Upload({ lang, id, done }: { lang: Language; id: string; done: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ seller: string; most: number; items: Unit[] }>(`/staff/uploads/${id}`);
  const [left, setLeft] = useState<string[]>([]);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const ready = data.items.filter((unit) => !unit.open.length);
  const chosen = ready.filter((unit) => !left.includes(unit.offerId)).slice(0, data.most);
  return (
    <>
      <ul className={ui.items}>
        {data.items.map((unit) => (
          <li key={unit.offerId} className={ui.row}>
            {unit.photo?.[0] && <img src={unit.photo[0].url} width={96} height={72} alt="" loading="lazy" />}
            <label className={ui.tick}>
              <input
                type="checkbox"
                disabled={unit.open.length > 0}
                checked={chosen.includes(unit)}
                onChange={(event) =>
                  setLeft(event.target.checked ? left.filter((one) => one !== unit.offerId) : [...left, unit.offerId])
                }
              />
              <span>
                {unit.typedAddress}, {typeName(lang, unit.type)}, {unit.areaSqft.toLocaleString("en-IN")}{" "}
                {t("sq ft", "वर्ग फुट")}, {money(unit.pricePaise, lang)},{" "}
                {t(`${unit.photos} photos`, `${unit.photos} फ़ोटो`)}
              </span>
            </label>
            {unit.open.length > 0 && (
              <Badge tone="wait">
                {t("Waits for", "बाकी जाँच")}: {unit.open.map((kind) => checkName(lang, kind)).join(", ")}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      {chosen.length > 0 ? (
        <Decide
          lang={lang}
          path={`/staff/uploads/${id}/approve`}
          done={() => {
            reload();
            done();
          }}
          choices={[
            {
              label: t(`Approve these ${chosen.length}`, `ये ${chosen.length} मंज़ूर करें`),
              body: { offers: chosen.map(({ offerId, mark }) => ({ offerId, mark })) },
            },
          ]}
        />
      ) : (
        <p>{t("None of them is ready for approval.", "इनमें से कोई अभी मंज़ूरी के लिए तैयार नहीं।")}</p>
      )}
    </>
  );
}

export function ListingRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Summary>(`/staff/offers/${row.offerId}/summary`);
  const [together, setTogether] = useState(false);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const [pass, refuse] = passFailChoices(t);
  // Of what stands here, which can be newer than the list.
  const body = { check: "approval", mark: data.checks.find((check) => check.kind === "approval")?.mark ?? null };
  return (
    <>
      <h2>
        {row.reason === "to_approve" ? t("New listing", "नया प्रस्ताव") : t("Public already", "पहले से सार्वजनिक")}
        {row.reason !== "to_approve" && `: ${reasonText(lang, row.reason)}`}
      </h2>
      <ListingFacts lang={lang} data={data} />
      {row.importId && (
        <details onToggle={(event) => setTogether(event.currentTarget.open)}>
          <summary>
            {t(
              `${row.uploadWaiting} listings of the same file wait. Look at them together`,
              `एक ही फ़ाइल के ${row.uploadWaiting} प्रस्ताव बाकी हैं। इन्हें साथ देखें`,
            )}
          </summary>
          {together && <Upload lang={lang} id={row.importId} done={done} />}
        </details>
      )}
      <Decide
        lang={lang}
        path={`/staff/offers/${row.offerId}/decision`}
        done={done}
        choices={[
          { ...pass!, label: t("Approve", "मंज़ूर करें"), body: { ...pass!.body, ...body } },
          { ...refuse!, label: t("Refuse", "मना करें"), body: { ...refuse!.body, ...body } },
        ]}
      />
      <details>
        <summary>{t("Ask for new photos made on the spot", "मौके पर खींची नई फ़ोटो माँगें")}</summary>
        <Decide
          lang={lang}
          path={`/staff/offers/${row.offerId}/capture`}
          done={done}
          reasonLabel={t("What looks wrong. The seller reads it.", "क्या गलत लगता है। विक्रेता इसे पढ़ेगा।")}
          choices={[{ label: t("Ask for photos", "फ़ोटो माँगें"), body: {} }]}
        />
      </details>
      {data.mayAskCheck && (
        <details>
          <summary>{t("Ask to see the land first", "पहले ज़मीन देखने के लिए कहें")}</summary>
          <Decide
            lang={lang}
            path={`/staff/offers/${row.offerId}/live-check`}
            done={done}
            choices={[{ label: t("Ask for a video call or a visit", "वीडियो कॉल या विज़िट माँगें"), body: {} }]}
          />
        </details>
      )}
    </>
  );
}

/** The new text of a public listing beside the one that everyone sees. */
export function TextRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>{t("New description", "नया विवरण")}</h2>
      <Facts
        rows={[
          [t("Address", "पता"), row.typedAddress],
          [t("Seller", "विक्रेता"), row.seller],
          [t("Public now", "अभी सार्वजनिक"), row.description],
          [t("New", "नया"), row.waitingDescription],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/offers/${row.offerId}/text`}
        done={done}
        choices={passFailChoices(t).map((choice) => ({
          ...choice,
          body: { ...choice.body, text: row.waitingDescription },
        }))}
      />
    </>
  );
}

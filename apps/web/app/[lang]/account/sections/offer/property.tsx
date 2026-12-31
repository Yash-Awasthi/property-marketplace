"use client";

import { type FormEvent, useRef, useState } from "react";
import { MapGround } from "@/components/bones";
import { Field, Problem } from "@/components/forms";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { area, latin } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { OwnOffer } from "@/lib/types";
import { PinStep } from "../../../list/pin-step";
import type { SellerOffer } from "./why";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

/** The corners without the last one, which repeats the first. */
const cornersOf = (offer: SellerOffer): Spot[] => offer.boundaryGeojson?.coordinates[0]?.slice(0, -1) ?? [];

interface Candidate {
  id: string;
  typedAddress: string;
  areaSqft: number;
  metres?: number;
}

/**
 * Address, pin, area and boundary of a property that was never public. Its only seller may change
 * them. For every other one the server answers that it cannot be done, and a correction is asked for.
 */
export function EditProperty({
  lang,
  offer,
  onSaved,
}: {
  lang: Language;
  offer: SellerOffer;
  onSaved: (offer: OwnOffer) => void;
}) {
  const t = pick(lang);
  const [shown, setShown] = useState(false);
  return (
    <section className={ui.section} id="property">
      <h2>{t("Address, pin and area", "पता, निशान और क्षेत्रफल")}</h2>
      <p className={ui.lead}>
        {t(
          "You can change these yourself until the page is public for the first time.",
          "पेज पहली बार सार्वजनिक होने तक आप इन्हें खुद बदल सकते हैं।",
        )}
      </p>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
      >
        {shown ? t("Close without saving", "बिना सहेजे बंद करें") : t("Change the address or place", "पता या जगह बदलें")}
      </button>
      {shown && (
        <Form
          lang={lang}
          offer={offer}
          onSaved={(next) => {
            setShown(false);
            onSaved(next);
          }}
        />
      )}
    </section>
  );
}

function Form({ lang, offer, onSaved }: { lang: Language; offer: SellerOffer; onSaved: (offer: OwnOffer) => void }) {
  const t = pick(lang);
  const stored = offer.details.area ?? { value: offer.areaSqft, unit: "sqft" };
  const centre: Spot = [offer.longitude, offer.latitude];
  const [address, setAddress] = useState(offer.typedAddress);
  const [pinCode, setPinCode] = useState(offer.pinCode);
  const [size, setSize] = useState(String(stored.value));
  const [unit, setUnit] = useState(stored.unit);
  const [bedrooms, setBedrooms] = useState(String(offer.bedrooms ?? ""));
  const [pin, setPin] = useState<{ at: Spot; from: "map" | "device"; placed: boolean }>({
    at: centre,
    from: "map",
    placed: true,
  });
  const [boundary, setBoundary] = useState(() => cornersOf(offer));
  const [drawing, setDrawing] = useState(false);
  const [matches, setMatches] = useState<{ items: Candidate[] } | null>(null);
  const { busy, error, run } = useAction();
  /** The middle of the drawing map, where the button puts a corner. */
  const aim = useRef<Spot | null>(null);
  const land = offer.type === "plot" || offer.type === "farmland";
  const sizeNumber = Number(size.replace(/,/g, ""));

  const pinMoved = pin.at.some((value, axis) => Math.abs(value - centre[axis]!) > 1e-6);
  const changes = {
    ...(address.trim() !== offer.typedAddress && { typedAddress: address.trim() }),
    ...(pinCode.trim() !== offer.pinCode && { pinCode: pinCode.trim() }),
    ...((sizeNumber !== stored.value || unit !== stored.unit) && { area: { value: sizeNumber, unit } }),
    ...(bedrooms && Number(bedrooms) !== offer.bedrooms && { bedrooms: Number(bedrooms) }),
    ...(pinMoved && { longitude: pin.at[0], latitude: pin.at[1], locationFrom: pin.from }),
    ...(JSON.stringify(boundary) !== JSON.stringify(cornersOf(offer)) && {
      boundary: boundary.length ? boundary : null,
    }),
  };
  const faults = {
    typedAddress: address.trim().length < 10 ? t("Write the full address", "पूरा पता लिखें") : error?.fields.typedAddress,
    pinCode: /^[1-9][0-9]{5}$/.test(pinCode.trim())
      ? error?.fields.pinCode
      : t("A PIN code has six digits", "पिन कोड में छह अंक होते हैं"),
    area: sizeNumber > 0 ? error?.fields["area.value"] : t("Write the area as a number", "क्षेत्रफल अंकों में लिखें"),
  };
  const invalid =
    address.trim().length < 10 ||
    !/^[1-9][0-9]{5}$/.test(pinCode.trim()) ||
    !(sizeNumber > 0) ||
    (pinMoved && !pin.placed) ||
    (boundary.length > 0 && boundary.length < 3);

  const save = async (different: boolean) => {
    const next = await run(async () => {
      try {
        return await api<OwnOffer>(`/offers/${offer.id}/property`, {
          method: "PATCH",
          headers: { "if-match": `"${offer.version}"` },
          body: { ...changes, different },
        });
      } catch (problem) {
        const found = (problem as { code?: string; extra?: { candidates?: Candidate[] } } | null) ?? {};
        if (found.code !== "POSSIBLE_MATCH") throw problem;
        setMatches({ items: found.extra?.candidates ?? [] });
        return undefined;
      }
    });
    if (next) onSaved(next);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) void save(false);
  };
  const corners = (next: Spot[]) => {
    setMatches(null);
    setBoundary(next);
  };

  return (
    <form className={`${ui.stack} ${ui.section}`} onSubmit={submit} noValidate>
      <Field label={t("Full address", "पूरा पता")} fault={faults.typedAddress}>
        {(field) => (
          <textarea {...field} maxLength={300} value={address} onChange={(event) => setAddress(event.target.value)} />
        )}
      </Field>
      <Field label={t("PIN code", "पिन कोड")} fault={faults.pinCode}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            inputMode="numeric"
            value={pinCode}
            onChange={(event) => setPinCode(latin(event.target.value))}
          />
        )}
      </Field>
      <div className={ui.two}>
        <Field label={t("Area", "क्षेत्रफल")} fault={faults.area}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              inputMode="decimal"
              value={size}
              onChange={(event) => setSize(latin(event.target.value))}
            />
          )}
        </Field>
        <Field label={t("Unit", "इकाई")}>
          {(field) => (
            <select {...field} value={unit} onChange={(event) => setUnit(event.target.value)}>
              <option value="sqft">{t("Square feet", "वर्ग फुट")}</option>
              <option value="sqm">{t("Square metres", "वर्ग मीटर")}</option>
              <option value="sqyd">{t("Square yards", "वर्ग गज")}</option>
              <option value="decimal">{t("Decimal", "डिसमिल")}</option>
              <option value="acre">{t("Acre", "एकड़")}</option>
              <option value="hectare">{t("Hectare", "हेक्टेयर")}</option>
            </select>
          )}
        </Field>
      </div>
      {(offer.type === "flat" || offer.type === "home") && (
        <Field
          label={t("Bedrooms", "बेडरूम")}
          help={t("0 for a studio", "स्टूडियो के लिए 0")}
          fault={error?.fields.bedrooms}
        >
          {(field) => (
            <input
              {...field}
              className={ui.input}
              type="number"
              min={0}
              max={50}
              value={bedrooms}
              onChange={(event) => setBedrooms(event.target.value)}
            />
          )}
        </Field>
      )}
      <PinStep
        lang={lang}
        centre={centre}
        at={pin.at}
        placed={pin.placed}
        onMove={(at, from) => {
          setMatches(null);
          setPin({ at, from, placed: false });
        }}
        onPlaced={(placed) => setPin((old) => ({ ...old, placed }))}
      />
      {error?.fields.latitude && <p className={ui.fault}>{error.fields.latitude}</p>}
      {land && (
        <div className={ui.stack}>
          <h3>{t("Boundary", "सीमा")}</h3>
          {error?.fields.boundary && <p className={ui.fault}>{error.fields.boundary}</p>}
          {drawing && (
            <PlaceMap
              lang={lang}
              label={t("Map for drawing the boundary", "सीमा बनाने का नक्शा")}
              center={pin.at}
              zoom={18}
              shape={boundary}
              onShape={corners}
              onPin={(at) => {
                aim.current = at;
              }}
            />
          )}
          <p role="status">{t(`${boundary.length} corners`, `${boundary.length} कोने`)}</p>
          <div className={ui.row}>
            {drawing ? (
              <>
                <button
                  type="button"
                  className={ui.button}
                  onClick={() => corners([...boundary, aim.current ?? pin.at])}
                >
                  {t("Put a corner under the pin", "निशान की जगह कोना रखें")}
                </button>
                <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setDrawing(false)}>
                  {t("Done", "हो गया")}
                </button>
              </>
            ) : (
              <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setDrawing(true)}>
                {t("Change the boundary", "सीमा बदलें")}
              </button>
            )}
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={!boundary.length}
              onClick={() => corners(boundary.slice(0, -1))}
            >
              {t("Undo", "पिछला हटाएँ")}
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={!boundary.length}
              onClick={() => corners([])}
            >
              {t("Clear", "सब हटाएँ")}
            </button>
          </div>
          {boundary.length > 0 && boundary.length < 3 && (
            <p className={ui.fault}>{t("A boundary needs three corners.", "सीमा के लिए तीन कोने चाहिए।")}</p>
          )}
        </div>
      )}
      <p className={ui.help}>
        {t(
          "A new pin, area or boundary means that a passed video check or visit has to be done again.",
          "नया निशान, क्षेत्रफल या सीमा होने पर हो चुकी वीडियो जाँच या विज़िट फिर करनी होगी।",
        )}
      </p>
      <Problem error={error} lang={lang} />
      {error?.code === "WRONG_STEP" && (
        <p className={ui.note}>
          {t(
            "Another seller shares this page, so ask for a correction instead.",
            "इस पेज पर और विक्रेता भी हैं, इसलिए सुधार माँगें।",
          )}
        </p>
      )}
      {matches && (
        <div className={ui.note} role="status">
          <p>
            {t(
              "This is very close to another property. Is yours a different one?",
              "यह किसी दूसरी संपत्ति के बहुत पास है। क्या आपकी अलग है?",
            )}
          </p>
          {matches.items.length > 0 && (
            <ul>
              {matches.items.map((item) => (
                <li key={item.id}>
                  {item.typedAddress}, {area(item.areaSqft, lang, offer.type === "farmland")}
                  {item.metres !== undefined && t(`, ${item.metres} m away`, `, ${item.metres} मीटर दूर`)}
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={busy}
            onClick={() => {
              setMatches(null);
              void save(true);
            }}
          >
            {t("Mine is a different place: save", "मेरी जगह अलग है: सहेजें")}
          </button>
        </div>
      )}
      <button type="submit" className={ui.button} disabled={busy || invalid || !Object.keys(changes).length}>
        {t("Save the address and place", "पता और जगह सहेजें")}
      </button>
    </form>
  );
}

"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Choices, Field, Problem } from "@/components/forms";
import type { Spot } from "@/components/map";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useKept } from "@/components/use";
import { ApiError, api, looksSignedIn } from "@/lib/api";
import { area } from "@/lib/format";
import type { Language } from "@/lib/site";
import { factName, factValue, pick, ROLES, roleName, TYPES, typeName } from "@/lib/text";
import type { Intent, Locality } from "@/lib/types";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

interface Form {
  intent: Intent | null;
  type: string | null;
  role: string | null;
  place: Locality | null;
  address: string;
  pinCode: string;
  at: Spot | null;
  from: "map" | "device";
  areaValue: string;
  areaUnit: string;
  bedrooms: string;
  boundary: Spot[];
  identity: Record<string, string>;
  details: Record<string, string>;
}

const EMPTY: Form = {
  intent: null,
  type: null,
  role: null,
  place: null,
  address: "",
  pinCode: "",
  at: null,
  from: "map",
  areaValue: "",
  areaUnit: "sqft",
  bedrooms: "",
  boundary: [],
  identity: {},
  details: {},
};

interface Match {
  id: string;
  typedAddress: string;
  areaSqft: number;
  metres?: number;
}

const NUMBERS = ["roadWidthFt", "bathrooms", "floor", "totalFloors", "builtYear", "parking", "totalUnits"];
const YES_NO = ["diverted", "partOfKhasra", "electricity"];
const OPTIONS: Record<string, string[]> = {
  landUse: ["residential", "commercial", "industrial", "agricultural"],
  facing: ["n", "ne", "e", "se", "s", "sw", "w", "nw"],
  water: ["municipal", "borewell", "both", "none"],
  furnishing: ["none", "part", "full"],
};
const FACTS: Record<string, string[]> = {
  plot: ["landUse", "diverted", "partOfKhasra", "roadWidthFt", "facing", "water", "electricity"],
  farmland: ["landUse", "diverted", "partOfKhasra", "roadWidthFt", "water", "electricity"],
  project: ["totalUnits", "readyBy", "noReraReason"],
  home: ["bathrooms", "totalFloors", "furnishing", "builtYear", "parking", "facing", "water", "electricity"],
  flat: ["bathrooms", "floor", "totalFloors", "furnishing", "builtYear", "parking", "facing", "water"],
  building: ["totalFloors", "builtYear", "parking", "water", "electricity"],
  commercial_unit: ["floor", "totalFloors", "furnishing", "builtYear", "parking", "electricity"],
};

/** The version of the text beside the box. The server knows it as settings.publicPlaceText. */
const PUBLIC_PLACE = "1";

export function ListForm({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [form, setForm, forget] = useKept<Form>("list-form", EMPTY);
  const [step, setStep] = useKept("list-step", 1);
  const [matches, setMatches] = useState<{ same: boolean; items: Match[] } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const { busy, error, run, clear } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const land = form.type === "plot" || form.type === "farmland";
  const unit = form.type === "flat" || form.type === "commercial_unit";
  const change = (part: Partial<Form>) => setForm((old) => ({ ...old, ...part }));

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus follows the step
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  const go = (next: number) => {
    moved.current = true;
    clear();
    setMatches(null);
    setStep(next);
  };

  const property = () => {
    const details: Record<string, unknown> = {};
    for (const key of FACTS[form.type ?? ""] ?? []) {
      const value = form.details[key]?.trim();
      if (!value) continue;
      details[key] = NUMBERS.includes(key) ? Number(value) : YES_NO.includes(key) ? value === "true" : value;
    }
    const identity = Object.fromEntries(Object.entries(form.identity).filter(([, value]) => value.trim()));
    return {
      type: form.type,
      localityId: form.place?.id,
      typedAddress: form.address,
      pinCode: form.pinCode.replace(/\D/g, ""),
      longitude: form.at?.[0],
      latitude: form.at?.[1],
      locationFrom: form.from,
      area: { value: Number(form.areaValue.replace(/,/g, "")), unit: form.areaUnit },
      ...(form.bedrooms && { bedrooms: Number(form.bedrooms) }),
      ...(land && form.boundary.length > 2 && { boundary: form.boundary }),
      details,
      identity,
    };
  };

  const create = (target: { propertyId?: string; different?: boolean }) =>
    run(async () => {
      try {
        const made = await api<{ id: string }>("/offers", {
          method: "POST",
          body: {
            intent: form.intent,
            sellerRole: form.role,
            publicPlace: PUBLIC_PLACE,
            ...(target.propertyId
              ? { propertyId: target.propertyId }
              : { property: property(), different: target.different ?? false }),
          },
        });
        forget();
        localStorage.removeItem("list-step");
        location.assign(`/${lang}/account/offers/${made.id}`);
      } catch (problem) {
        if (problem instanceof ApiError && problem.code === "ALREADY_LISTED") {
          location.assign(`/${lang}/account/offers/${problem.extra.offerId}`);
        } else if (problem instanceof ApiError && problem.code === "POSSIBLE_MATCH") {
          setMatches({ same: false, items: problem.extra.candidates as Match[] });
        } else throw problem;
      }
    });

  const compare = async (event: FormEvent) => {
    event.preventDefault();
    if (!looksSignedIn()) {
      location.assign(signInPath(lang));
      return;
    }
    const reply = await run(() =>
      api<{ result: string; property?: Match; candidates?: Match[] }>("/properties/match", {
        method: "POST",
        body: property(),
      }),
    );
    if (!reply) return;
    // Of a listing that is not public yet the server says only that it exists.
    if (reply.result === "new" || (reply.result === "same" && !reply.property)) await create({});
    else
      setMatches({
        same: reply.result === "same",
        items: reply.property ? [reply.property] : (reply.candidates ?? []),
      });
  };

  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => change({ at: [coords.longitude, coords.latitude], from: "device" }),
      () => {},
      { enableHighAccuracy: true, timeout: 15_000 },
    );

  const text = (key: string, label: string, help?: string) => (
    <Field label={label} help={help} fault={error?.fields[`identity.${key}`]}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          maxLength={120}
          value={form.identity[key] ?? ""}
          onChange={(event) => change({ identity: { ...form.identity, [key]: event.target.value } })}
        />
      )}
    </Field>
  );

  return (
    <section className={ui.section}>
      <p className={ui.help}>{t(`Step ${step} of 3`, `चरण ${step} / 3`)}</p>
      <h2 ref={heading} tabIndex={-1}>
        {step === 1 && t("What are you offering?", "आप क्या दे रहे हैं?")}
        {step === 2 && t("Where is it?", "यह कहाँ है?")}
        {step === 3 && t("Which one exactly?", "ठीक कौन सी?")}
      </h2>

      {step === 1 && (
        <form
          className={ui.stack}
          onSubmit={(event) => {
            event.preventDefault();
            go(2);
          }}
        >
          <Choices
            label={t("Sale or rent", "बिक्री या किराया")}
            value={form.intent}
            options={[
              ["sale", t("Sale", "बिक्री")],
              ["rent", t("Rent", "किराया")],
            ]}
            onChange={(intent) => change({ intent })}
          />
          <Choices
            label={t("Type", "प्रकार")}
            value={form.type}
            options={Object.keys(TYPES).map((key) => [key, typeName(lang, key)] as const)}
            onChange={(type) => change({ type, details: {}, identity: {}, boundary: [] })}
          />
          <Choices
            label={t("You are the", "आप हैं")}
            value={form.role}
            options={Object.keys(ROLES).map((key) => [key, roleName(lang, key)] as const)}
            onChange={(role) => change({ role })}
          />
          <button type="submit" className={ui.button} disabled={!form.intent || !form.type || !form.role}>
            {t("Continue", "आगे बढ़ें")}
          </button>
        </form>
      )}

      {step === 2 && (
        <form
          className={ui.stack}
          onSubmit={(event) => {
            event.preventDefault();
            go(3);
          }}
        >
          <PlaceInput
            lang={lang}
            value={form.place}
            onChange={(place) => change({ place, at: [place.longitude, place.latitude], from: "map" })}
          />
          <Field
            label={t("Full address", "पूरा पता")}
            help={
              unit
                ? t(
                    "Building, street and area. Leave out the flat number: it stays private.",
                    "इमारत, सड़क और इलाका। फ़्लैट नंबर न लिखें, वह निजी रहता है।",
                  )
                : t(
                    "House, plot or street, and area. Everyone will see it.",
                    "मकान, प्लॉट या सड़क, और इलाका। यह सबको दिखेगा।",
                  )
            }
          >
            {(field) => (
              <textarea
                {...field}
                required
                minLength={10}
                maxLength={300}
                value={form.address}
                onChange={(event) => change({ address: event.target.value })}
              />
            )}
          </Field>
          <Field label={t("PIN code", "पिन कोड")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                required
                inputMode="numeric"
                pattern="[1-9][0-9]{5}"
                value={form.pinCode}
                onChange={(event) => change({ pinCode: event.target.value })}
              />
            )}
          </Field>
          {form.at && (
            <div className={ui.stack}>
              <div>
                <h3>{t("Put the pin on the exact spot", "निशान सही जगह पर रखें")}</h3>
                <p className={ui.help}>
                  {t(
                    "Move the map until the point of the pin is on the property.",
                    "नक्शा खिसकाएँ, जब तक निशान की नोक संपत्ति पर न आ जाए।",
                  )}
                </p>
              </div>
              <PlaceMap
                lang={lang}
                label={t("Map for placing the pin", "निशान लगाने का नक्शा")}
                center={form.at}
                zoom={16}
                onPin={(at) => change({ at, from: "map" })}
              />
              <div className={ui.two}>
                {([1, 0] as const).map((axis) => (
                  <Field key={axis} label={axis ? t("Latitude", "अक्षांश") : t("Longitude", "देशांतर")}>
                    {(field) => (
                      <input
                        {...field}
                        className={ui.input}
                        type="number"
                        step="any"
                        required
                        value={form.at![axis]}
                        onChange={(event) => {
                          const at: Spot = [...form.at!];
                          at[axis] = event.target.valueAsNumber || at[axis];
                          change({ at, from: "map" });
                        }}
                      />
                    )}
                  </Field>
                ))}
              </div>
              <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={locate}>
                {t("I am there now: use my location", "मैं अभी वहीं हूँ: मेरी जगह लें")}
              </button>
            </div>
          )}
          <Buttons back={() => go(1)} lang={lang} disabled={!form.place || !form.at} />
        </form>
      )}

      {step === 3 && (
        <form className={ui.stack} onSubmit={compare}>
          {land && (
            <>
              <div className={ui.two}>
                {text("khasra", t("Khasra or survey number", "खसरा नंबर"), t("For example 48/1", "जैसे 48/1"))}
                {text("plot", t("Plot number, if there is one", "प्लॉट नंबर, यदि हो"))}
              </div>
              {text(
                "ulpin",
                t("ULPIN, if you know it", "ULPIN, यदि पता हो"),
                t("14 letters and digits", "14 अक्षर और अंक"),
              )}
            </>
          )}
          {unit && (
            <>
              {text("building", t("Building or project", "इमारत या प्रोजेक्ट"))}
              <div className={ui.two}>
                {text("tower", t("Tower, if any", "टावर, यदि हो"))}
                {text("floor", t("Floor", "मंज़िल"))}
                {text(
                  "unit",
                  t("Flat or unit number", "फ़्लैट या यूनिट नंबर"),
                  t("Only you and our staff see it", "केवल आप और हमारे कर्मचारी देखते हैं"),
                )}
              </div>
            </>
          )}
          {form.type === "project" && text("reraNumber", t("RERA number", "रेरा नंबर"))}
          {(form.type === "home" || form.type === "building") && (
            <>
              {text("municipalNumber", t("Municipal property number, if you have it", "नगर निगम का संपत्ति नंबर, यदि हो"))}
              <div className={ui.two}>
                {text("house", t("House or building number", "मकान या इमारत नंबर"))}
                {text("street", t("Street or lane", "सड़क या गली"))}
                {text("ward", t("Ward", "वार्ड"))}
              </div>
            </>
          )}

          <div className={ui.two}>
            <Field label={t("Area", "क्षेत्रफल")} fault={error?.fields["area.value"]}>
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  required
                  inputMode="decimal"
                  value={form.areaValue}
                  onChange={(event) => change({ areaValue: event.target.value })}
                />
              )}
            </Field>
            <Field label={t("Unit", "इकाई")}>
              {(field) => (
                <select {...field} value={form.areaUnit} onChange={(event) => change({ areaUnit: event.target.value })}>
                  <option value="sqft">{t("Square feet", "वर्ग फुट")}</option>
                  <option value="sqm">{t("Square metres", "वर्ग मीटर")}</option>
                  <option value="sqyd">{t("Square yards", "वर्ग गज")}</option>
                  <option value="decimal">{t("Decimal", "डिसमिल")}</option>
                  <option value="acre">{t("Acre", "एकड़")}</option>
                  <option value="hectare">{t("Hectare", "हेक्टेयर")}</option>
                </select>
              )}
            </Field>
            {!land && form.type !== "project" && form.type !== "commercial_unit" && (
              <Field label={t("Bedrooms", "बेडरूम")}>
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    type="number"
                    min={0}
                    max={50}
                    value={form.bedrooms}
                    onChange={(event) => change({ bedrooms: event.target.value })}
                  />
                )}
              </Field>
            )}
          </div>

          {land && form.at && (
            <div className={ui.stack}>
              <div>
                <h3>{t("Boundary", "सीमा")}</h3>
                <p className={ui.help}>
                  {t(
                    "Tap each corner in order. It lets us find overlapping plots.",
                    "हर कोने को क्रम से छुएँ। इससे हम एक-दूसरे पर चढ़े प्लॉट पहचानते हैं।",
                  )}
                </p>
              </div>
              {drawing ? (
                <PlaceMap
                  lang={lang}
                  label={t("Map for drawing the boundary", "सीमा बनाने का नक्शा")}
                  center={form.at}
                  zoom={18}
                  shape={form.boundary}
                  onShape={(boundary) => change({ boundary })}
                />
              ) : (
                <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setDrawing(true)}>
                  {form.boundary.length ? t("Change the boundary", "सीमा बदलें") : t("Draw the boundary", "सीमा बनाएँ")}
                </button>
              )}
              {form.boundary.length > 0 && (
                <div className={ui.row}>
                  <p>{t(`${form.boundary.length} corners`, `${form.boundary.length} कोने`)}</p>
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    onClick={() => change({ boundary: form.boundary.slice(0, -1) })}
                  >
                    {t("Remove the last corner", "आखिरी कोना हटाएँ")}
                  </button>
                </div>
              )}
            </div>
          )}

          <details>
            <summary>{t("More facts", "और जानकारी")}</summary>
            <div className={`${ui.two} ${ui.section}`}>
              {(FACTS[form.type ?? ""] ?? []).map((key) => (
                <Field key={key} label={factName(lang, key)} fault={error?.fields[`details.${key}`]}>
                  {(field) => {
                    const value = form.details[key] ?? "";
                    const set = (next: string) => change({ details: { ...form.details, [key]: next } });
                    const options = YES_NO.includes(key) ? ["true", "false"] : OPTIONS[key];
                    return options ? (
                      <select {...field} value={value} onChange={(event) => set(event.target.value)}>
                        <option value="">{t("Not given", "नहीं बताया")}</option>
                        {options.map((option) => (
                          <option key={option} value={option}>
                            {factValue(lang, option)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        {...field}
                        className={ui.input}
                        type={key === "readyBy" ? "date" : NUMBERS.includes(key) ? "number" : "text"}
                        value={value}
                        onChange={(event) => set(event.target.value)}
                      />
                    );
                  }}
                </Field>
              ))}
            </div>
          </details>

          <label className={ui.row}>
            <input type="checkbox" required />
            <span>
              {t(
                "I agree that the exact place is shown on the public map while this offer is public. The flat number stays private.",
                "मैं सहमत हूँ कि प्रस्ताव के सार्वजनिक रहने तक नक्शे पर ठीक जगह दिखाई जाए। फ़्लैट नंबर निजी रहता है।",
              )}
            </span>
          </label>
          <Problem error={error} lang={lang} />
          {matches && (
            <div className={ui.note} role="status">
              <h3>
                {matches.same
                  ? t("This property already has a page", "इस संपत्ति का पेज पहले से है")
                  : t("Is it one of these?", "क्या यह इनमें से एक है?")}
              </h3>
              <p>
                {matches.same
                  ? t(
                      "You can add your own offer to it, with your own price and photos.",
                      "आप उसी पर अपना प्रस्ताव, अपनी कीमत और फ़ोटो के साथ जोड़ सकते हैं।",
                    )
                  : t(
                      "These are very close to your pin and about the same size.",
                      "ये आपके निशान के बहुत पास और लगभग उतनी ही बड़ी हैं।",
                    )}
              </p>
              <ul className={ui.items}>
                {matches.items.map((item) => (
                  <li key={item.id}>
                    <p>
                      {item.typedAddress}, {area(item.areaSqft, lang)}
                      {item.metres !== undefined && t(`, ${item.metres} m away`, `, ${item.metres} मी. दूर`)}
                    </p>
                    <button
                      type="button"
                      className={ui.button}
                      disabled={busy}
                      onClick={() => create({ propertyId: item.id })}
                    >
                      {t("This is it: add my offer", "यही है: मेरा प्रस्ताव जोड़ें")}
                    </button>
                  </li>
                ))}
              </ul>
              {!matches.same && (
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={busy}
                  onClick={() => create({ different: true })}
                >
                  {t("No, mine is a different place", "नहीं, मेरी जगह अलग है")}
                </button>
              )}
              {!matches.same && (
                <p className={ui.help}>
                  {t(
                    "A reviewer will compare them before yours is public.",
                    "आपकी संपत्ति दिखने से पहले जाँचकर्ता तुलना करेगा।",
                  )}
                </p>
              )}
            </div>
          )}
          {!matches && <Buttons back={() => go(2)} lang={lang} disabled={busy} />}
        </form>
      )}
    </section>
  );
}

function Buttons({ back, lang, disabled }: { back: () => void; lang: Language; disabled: boolean }) {
  const t = pick(lang);
  return (
    <div className={ui.row}>
      <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={back}>
        {t("Back", "पीछे")}
      </button>
      <button type="submit" className={ui.button} disabled={disabled}>
        {t("Continue", "आगे बढ़ें")}
      </button>
    </div>
  );
}

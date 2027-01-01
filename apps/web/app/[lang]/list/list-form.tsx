"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { MapGround } from "@/components/bones";
import { Choices, Field, Problem, Waiting } from "@/components/forms";
import type { Spot } from "@/components/map";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useConsent, useKept } from "@/components/use";
import { ApiError, api, looksSignedIn } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { latin, sizeOf } from "@/lib/format";
import { FACTS, factsOf, NUMBERS, OPTIONS, YES_NO } from "@/lib/listing-facts";
import type { Language } from "@/lib/site";
import { factName, factValue, pick, ROLES, roleFor, typeChoices, typeName } from "@/lib/text";
import type { Intent, Locality } from "@/lib/types";
import { AreaInput } from "./area-input";
import { Aside, Steps } from "./aside";
import styles from "./list.module.css";
import { PinStep } from "./pin-step";
import { ProjectPick } from "./project-pick";

const PropertyMap = dynamic(() => import("@/app/[lang]/property/[id]/parts").then((module) => module.PropertyMap), {
  ssr: false,
});
const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

interface Form {
  step: number;
  intent: Intent | null;
  type: string | null;
  role: string | null;
  place: Locality | null;
  address: string;
  pinCode: string;
  /** Where the person has put the pin. Until then the map opens on the middle of the place. */
  at: Spot | null;
  placed: boolean;
  from: "map" | "device";
  /** Colony, society or sector in the words of the seller. */
  areaName: string;
  projectName: string;
  /** The project on the site that a flat or shop is in. */
  projectId?: string;
  areaValue: string;
  areaUnit: string;
  bedrooms: string;
  boundary: Spot[];
  identity: Record<string, string>;
  details: Record<string, string>;
}

const UNITS: [string, string, string][] = [
  ["sqft", "Square feet", "वर्ग फुट"],
  ["sqm", "Square metres", "वर्ग मीटर"],
  ["sqyd", "Square yards", "वर्ग गज"],
  ["decimal", "Decimal", "डिसमिल"],
  ["acre", "Acre", "एकड़"],
  ["hectare", "Hectare", "हेक्टेयर"],
];

const EMPTY: Form = {
  step: 1,
  intent: null,
  type: null,
  role: null,
  place: null,
  address: "",
  pinCode: "",
  at: null,
  placed: false,
  from: "map",
  areaName: "",
  projectName: "",
  areaValue: "",
  areaUnit: "sqft",
  bedrooms: "",
  boundary: [],
  identity: {},
  details: {},
};

/** Numbers that name one property. They are typed again rather than stored in the browser. */
const UNSTORED = ["unit", "khasra", "ulpin", "municipalNumber"];
const stored = (form: Form): Form => ({
  ...form,
  at: null,
  placed: false,
  from: "map",
  boundary: [],
  identity: Object.fromEntries(Object.entries(form.identity).filter(([key]) => !UNSTORED.includes(key))),
});

interface Candidate {
  id: string;
  typedAddress: string;
  areaSqft: number;
  metres?: number;
}

/** `same`: this property has a page. Otherwise likely matches, of which only public ones are listed. */
interface Match {
  same: boolean;
  items: Candidate[];
}

export function ListForm({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [form, setForm, forget] = useKept<Form>("listing", EMPTY, stored);
  const [matches, setMatches] = useState<Match | null>(null);
  const [drawing, setDrawing] = useState(false);
  const { busy, error, run, clear } = useAction();
  const consent = useConsent();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  /** The middle of the drawing map, where the button puts a corner. */
  const aim = useRef<Spot | null>(null);
  const land = form.type === "plot" || form.type === "farmland";
  const unit = form.type === "flat" || form.type === "commercial_unit";
  const pg = form.type === "pg";
  const bedrooms = !land && !pg && form.type !== "project" && form.type !== "commercial_unit";
  const facts = (FACTS[form.type ?? ""] ?? []).filter((key) => key !== "forWhom" || consent.data?.pgForWhom);
  /** Its number names one place, so no seller can have another with the same one. */
  const oneEach = land || form.type === "project";
  // The pin is not stored, so after a reload it is placed again before the last step.
  const step = form.step === 3 && !(form.place && form.placed) ? 2 : form.step;
  // A match is about the details as they were, so it goes when one changes.
  const change = (part: Partial<Form>) => {
    setMatches(null);
    setForm((old) => ({ ...old, ...part }));
  };
  const fault = (path: string) => error?.fields[path] ?? error?.fields[`property.${path}`];

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus follows the step
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  const go = (next: number) => {
    moved.current = true;
    // Going back keeps what was wrong, to show it beside the field.
    if (next > step) clear();
    setDrawing(false);
    change({ step: next });
  };

  const property = () => {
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
      ...(form.areaName?.trim().length > 1 && { areaName: form.areaName }),
      ...(form.type === "project" && form.projectName.trim() && { projectName: form.projectName }),
      ...(unit && form.projectId && { projectId: form.projectId }),
      ...(bedrooms && form.bedrooms && { bedrooms: Number(form.bedrooms) }),
      ...(land && form.boundary.length > 2 && { boundary: form.boundary }),
      details: factsOf(form.type ?? "", form.details),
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
            publicPlace: consent.data?.publicPlace.version,
            ...(target.propertyId
              ? { propertyId: target.propertyId, ...(unit && form.projectId && { projectId: form.projectId }) }
              : { property: property(), different: target.different ?? false }),
          },
        });
        forget();
        location.assign(`/${lang}/account/offers/${made.id}`);
      } catch (problem) {
        if (problem instanceof ApiError && problem.code === "ALREADY_LISTED") {
          location.assign(`/${lang}/account/offers/${problem.extra.offerId as string}`);
        } else if (problem instanceof ApiError && problem.code === "POSSIBLE_MATCH") {
          setMatches({ same: false, items: problem.extra.candidates as Candidate[] });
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
      api<{ result: string; property?: Candidate; candidates?: Candidate[] }>("/properties/match", {
        method: "POST",
        body: property(),
      }),
    );
    if (!reply) return;
    // Of a listing that is not public yet the server says only that it exists. Land and projects
    // have one page for each number, so there is nothing to ask.
    if (reply.result === "new" || (reply.result === "same" && !reply.property && oneEach)) await create({});
    else
      setMatches({
        same: reply.result === "same",
        items: reply.property ? [reply.property] : (reply.candidates ?? []),
      });
  };

  const text = (key: string, label: string, help?: string, required?: boolean) => (
    <Field label={label} help={help} fault={fault(`identity.${key}`)}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          maxLength={key === "building" || key === "street" ? 120 : 60}
          required={required}
          autoComplete="off"
          value={form.identity[key] ?? ""}
          onChange={(event) => change({ identity: { ...form.identity, [key]: event.target.value } })}
        />
      )}
    </Field>
  );

  const corners = (boundary: Spot[]) => change({ boundary });
  const filled = (value: string | undefined) => Boolean(value?.trim());
  const needs: [string, boolean][] =
    step === 1
      ? [
          [t("Sale or rent", "बिक्री या किराया"), Boolean(form.intent)],
          [t("Type", "प्रकार"), Boolean(form.type)],
          [t("Who you are", "आप कौन हैं"), Boolean(form.role)],
        ]
      : step === 2
        ? [
            [t("City or locality", "शहर या इलाका"), Boolean(form.place)],
            [t("Full address", "पूरा पता"), form.address.trim().length >= 10],
            [t("PIN code", "पिन कोड"), /^[1-9]\d{5}$/.test(form.pinCode.trim())],
            [t("The pin on the map", "नक्शे पर निशान"), form.placed],
          ]
        : [
            ...(unit
              ? ([
                  [t("Building or project", "इमारत या प्रोजेक्ट"), filled(form.identity.building)],
                  [t("Flat or unit number", "फ़्लैट या यूनिट नंबर"), filled(form.identity.unit)],
                ] as [string, boolean][])
              : []),
            ...(form.type === "project"
              ? ([[t("Name of the project", "प्रोजेक्ट का नाम"), filled(form.projectName)]] as [string, boolean][])
              : []),
            [t("Area", "क्षेत्रफल"), filled(form.areaValue)],
            ...(form.type === "flat" || form.type === "home"
              ? ([[t("Bedrooms", "बेडरूम"), filled(form.bedrooms)]] as [string, boolean][])
              : []),
          ];
  const where = form.place && ((lang === "hi" && form.place.nameHi) || form.place.nameEn);
  const unitName = UNITS.find(([key]) => key === form.areaUnit)!;
  const shown = {
    title: [
      form.type ? typeName(lang, form.type) : t("Your property", "आपकी संपत्ति"),
      form.intent && (form.intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")),
      where && t(`in ${where}`, `, ${where}`),
    ]
      .filter(Boolean)
      .join(" ")
      .replace(" ,", ","),
    size: form.areaValue && `${form.areaValue} ${t(unitName[1], unitName[2]).toLowerCase()}`,
    address: form.address,
  };

  return (
    <div className={styles.list}>
      <section className={styles.form}>
        <Steps lang={lang} step={step} go={go} />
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
              // Asked for now: the pin and the flat number typed later would not survive the trip.
              if (looksSignedIn()) go(2);
              else location.assign(signInPath(lang));
            }}
          >
            <Choices
              label={t("Sale or rent", "बिक्री या किराया")}
              value={form.intent}
              options={[
                ["sale", t("Sale", "बिक्री")],
                ["rent", t("Rent", "किराया")],
              ]}
              onChange={(intent) => change({ intent, ...(pg && intent === "sale" && { type: null }) })}
            />
            <Choices
              label={t("Type", "प्रकार")}
              value={form.type}
              options={typeChoices(lang)}
              onChange={(type) =>
                change({
                  type,
                  details: {},
                  identity: {},
                  boundary: [],
                  projectName: "",
                  bedrooms: "",
                  ...(type === "pg" && {
                    intent: "rent",
                    role: ["owner", "representative"].includes(form.role ?? "") ? form.role : null,
                  }),
                })
              }
            />
            <Choices
              label={t("You are the", "आप हैं")}
              value={form.role}
              help={
                pg
                  ? t(
                      "The operator shows a lease that allows a PG. The owner shows the ownership papers.",
                      "संचालक वह लीज़ दिखाता है जिसमें पीजी की अनुमति हो। मालिक मालिकाना कागज़ दिखाता है।",
                    )
                  : undefined
              }
              options={Object.keys(ROLES)
                .filter((key) => !pg || key === "owner" || key === "representative")
                .map((key) => [key, roleFor(lang, key, form.type ?? "")] as const)}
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
              listing
              lang={lang}
              value={form.place}
              onChange={(place) =>
                change({
                  place,
                  at: null,
                  placed: false,
                  boundary: [],
                  // A colony of the place before is not in this one.
                  ...(place?.id !== form.place?.id && { areaName: "" }),
                })
              }
              onClear={() => change({ place: null, at: null, placed: false, boundary: [], areaName: "" })}
            />
            {[fault("localityId"), fault("district")].map(
              (message) =>
                message && (
                  <p key={message} className={ui.fault}>
                    {message}
                  </p>
                ),
            )}
            {form.place && (
              <AreaInput
                lang={lang}
                place={form.place}
                value={form.areaName ?? ""}
                fault={fault("areaName")}
                onChange={(areaName) => change({ areaName })}
              />
            )}
            <Field
              label={t("Full address", "पूरा पता")}
              fault={fault("typedAddress")}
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
            <Field label={t("PIN code", "पिन कोड")} fault={fault("pinCode")}>
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  required
                  inputMode="numeric"
                  pattern="[1-9][0-9]{5}"
                  value={form.pinCode}
                  onChange={(event) => change({ pinCode: latin(event.target.value) })}
                />
              )}
            </Field>
            {form.place && (
              <PinStep
                key={form.place.id}
                lang={lang}
                centre={[form.place.longitude, form.place.latitude]}
                at={form.at}
                placed={form.placed}
                onMove={(at, from) => change({ at, from, placed: false })}
                onPlaced={(placed) => change({ placed })}
              />
            )}
            <Buttons back={() => go(1)} lang={lang} disabled={!form.place || !form.placed} />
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
                {form.at && (
                  <ProjectPick
                    lang={lang}
                    at={form.at}
                    value={form.projectId ?? ""}
                    fault={fault("projectId")}
                    onPick={(projectId, name) =>
                      change({ projectId, ...(name && { identity: { ...form.identity, building: name } }) })
                    }
                  />
                )}
                {text("building", t("Building or project", "इमारत या प्रोजेक्ट"), undefined, true)}
                <div className={ui.two}>
                  {text("tower", t("Tower, if any", "टावर, यदि हो"))}
                  {text("floor", t("Floor", "मंज़िल"))}
                  {text(
                    "unit",
                    t("Flat or unit number", "फ़्लैट या यूनिट नंबर"),
                    t("Only you and our staff see it", "केवल आप और हमारे कर्मचारी देखते हैं"),
                    true,
                  )}
                </div>
              </>
            )}
            {form.type === "project" && (
              <>
                <Field label={t("Name of the project", "प्रोजेक्ट का नाम")} fault={fault("projectName")}>
                  {(field) => (
                    <input
                      {...field}
                      className={ui.input}
                      required
                      maxLength={120}
                      value={form.projectName}
                      onChange={(event) => change({ projectName: event.target.value })}
                    />
                  )}
                </Field>
                {text("reraNumber", t("RERA number", "रेरा नंबर"))}
              </>
            )}
            {(form.type === "home" || form.type === "building" || pg) && (
              <>
                {pg && text("building", t("Name of the PG, if it has one", "पीजी का नाम, यदि हो"))}
                {text(
                  "municipalNumber",
                  t("Municipal property number, if you have it", "नगर निगम का संपत्ति नंबर, यदि हो"),
                )}
                <div className={ui.two}>
                  {text("house", t("House or building number", "मकान या इमारत नंबर"))}
                  {text("street", t("Street or lane", "सड़क या गली"))}
                  {text("ward", t("Ward", "वार्ड"))}
                </div>
              </>
            )}

            <div className={ui.two}>
              <Field
                label={pg ? t("Area of the whole house", "पूरे घर का क्षेत्रफल") : t("Area", "क्षेत्रफल")}
                fault={fault("area.value")}
              >
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    required
                    inputMode="decimal"
                    value={form.areaValue}
                    onChange={(event) => change({ areaValue: latin(event.target.value) })}
                  />
                )}
              </Field>
              <Field label={t("Unit", "इकाई")}>
                {(field) => (
                  <select
                    {...field}
                    value={form.areaUnit}
                    onChange={(event) => change({ areaUnit: event.target.value })}
                  >
                    {UNITS.map(([key, en, hi]) => (
                      <option key={key} value={key}>
                        {t(en, hi)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {bedrooms && (
                <Field
                  label={t("Bedrooms", "बेडरूम")}
                  help={t("0 for a studio", "स्टूडियो के लिए 0")}
                  fault={fault("bedrooms")}
                >
                  {(field) => (
                    <input
                      {...field}
                      className={ui.input}
                      type="number"
                      min={0}
                      max={50}
                      required={form.type === "flat" || form.type === "home"}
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
                      "Tap each corner in order, or move the map and use the button. It lets us find overlapping plots.",
                      "हर कोने को क्रम से छुएँ, या नक्शा खिसकाकर बटन दबाएँ। इससे हम एक-दूसरे पर चढ़े प्लॉट पहचानते हैं।",
                    )}
                  </p>
                  {fault("boundary") && <p className={ui.fault}>{fault("boundary")}</p>}
                </div>
                {drawing && (
                  <PlaceMap
                    lang={lang}
                    label={t("Map for drawing the boundary", "सीमा बनाने का नक्शा")}
                    center={form.at}
                    zoom={18}
                    shape={form.boundary}
                    onShape={corners}
                    onPin={(at) => {
                      aim.current = at;
                    }}
                  />
                )}
                <p role="status">{t(`${form.boundary.length} corners`, `${form.boundary.length} कोने`)}</p>
                <div className={ui.row}>
                  {drawing ? (
                    <>
                      <button
                        type="button"
                        className={ui.button}
                        onClick={() => corners([...form.boundary, aim.current ?? form.at!])}
                      >
                        {t("Put a corner under the pin", "निशान की जगह कोना रखें")}
                      </button>
                      <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setDrawing(false)}>
                        {t("Done", "हो गया")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      onClick={() => {
                        aim.current = null;
                        setDrawing(true);
                      }}
                    >
                      {form.boundary.length
                        ? t("Change the boundary", "सीमा बदलें")
                        : t("Draw the boundary", "सीमा बनाएँ")}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={!form.boundary.length}
                    onClick={() => corners(form.boundary.slice(0, -1))}
                  >
                    {t("Undo", "पिछला हटाएँ")}
                  </button>
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={!form.boundary.length}
                    onClick={() => corners([])}
                  >
                    {t("Clear", "सब हटाएँ")}
                  </button>
                </div>
                {form.boundary.length > 0 && form.boundary.length < 3 && (
                  <p className={ui.help}>{t("A boundary needs three corners.", "सीमा के लिए तीन कोने चाहिए।")}</p>
                )}
              </div>
            )}

            <details key={form.type} open={pg}>
              <summary>
                {pg
                  ? t("What the price includes, and the house rules", "कीमत में क्या शामिल है, और घर के नियम")
                  : t("More facts", "और जानकारी")}
              </summary>
              <div className={`${ui.two} ${ui.section}`}>
                {facts.map((key) => (
                  <Field key={key} label={factName(lang, key)} fault={fault(`details.${key}`)}>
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
                          type={
                            key === "readyBy"
                              ? "date"
                              : key === "closesAt"
                                ? "time"
                                : NUMBERS.includes(key)
                                  ? "number"
                                  : "text"
                          }
                          step={NUMBERS.includes(key) ? "any" : undefined}
                          value={value}
                          onChange={(event) => set(event.target.value)}
                        />
                      );
                    }}
                  </Field>
                ))}
              </div>
            </details>

            {form.at && (
              <div className={ui.stack}>
                <div>
                  <h3>{t("Buyers will see this", "खरीदार यह देखेंगे")}</h3>
                  <p>
                    {t(
                      "Everybody will see the exact place of your property on this map, even without an account.",
                      "आपकी संपत्ति की ठीक जगह इस नक्शे पर सबको दिखेगी, बिना खाते वालों को भी।",
                    )}
                  </p>
                </div>
                <PropertyMap
                  key={`${form.at.join()};${form.boundary.join()}`}
                  lang={lang}
                  at={form.at}
                  shape={form.boundary}
                />
                {consent.data ? (
                  <label className={ui.tick}>
                    <input type="checkbox" required onChange={() => setMatches(null)} />
                    <span>{consent.data.publicPlace[lang]}</span>
                  </label>
                ) : (
                  <Waiting error={consent.error} lang={lang} retry={consent.reload} />
                )}
              </div>
            )}
            <Problem error={error} lang={lang} />
            {matches && (
              <div className={ui.note} role="status">
                <h3>
                  {matches.same
                    ? matches.items.length
                      ? t("This property already has a page", "इस संपत्ति का पेज पहले से है")
                      : t("Somebody already offers this home", "यह घर पहले से किसी ने सूची में डाला है")
                    : matches.items.length
                      ? t("Is it one of these?", "क्या यह इनमें से एक है?")
                      : t("Our staff will look at it", "हमारे कर्मचारी इसे देखेंगे")}
                </h3>
                <p>
                  {matches.same
                    ? t(
                        "You can add your own offer to it, with your own price and photos.",
                        "आप उसी पर अपना प्रस्ताव, अपनी कीमत और फ़ोटो के साथ जोड़ सकते हैं।",
                      )
                    : matches.items.length
                      ? t(
                          "These are near your pin or have the same number. If yours is another one, our staff will compare them before it is public.",
                          "ये आपके निशान के पास हैं या इनका नंबर वही है। आपकी अलग है, तो सार्वजनिक होने से पहले हमारे कर्मचारी तुलना करेंगे।",
                        )
                      : t(
                          "Our staff will look at your listing before it is public.",
                          "सार्वजनिक होने से पहले हमारे कर्मचारी आपकी लिस्टिंग देखेंगे।",
                        )}
                </p>
                <ul className={ui.items}>
                  {matches.items.map((item) => (
                    <li key={item.id}>
                      <p>
                        {item.typedAddress}, {sizeOf({ type: form.type ?? "", areaSqft: item.areaSqft }, lang)}
                        {item.metres !== undefined && t(`, ${item.metres} m away`, `, ${item.metres} मीटर दूर`)}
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
                <div className={ui.row}>
                  {matches.same && !matches.items.length && (
                    <button type="button" className={ui.button} disabled={busy} onClick={() => create({})}>
                      {t("This is it: add my offer", "यही है: मेरा प्रस्ताव जोड़ें")}
                    </button>
                  )}
                  {!(matches.same && oneEach) && (
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      disabled={busy}
                      onClick={() => create({ different: true })}
                    >
                      {t("Mine is a different place: send it", "मेरी जगह अलग है: भेजें")}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    onClick={() => {
                      setMatches(null);
                      heading.current?.focus();
                    }}
                  >
                    {t("Change my details", "अपनी जानकारी बदलें")}
                  </button>
                </div>
              </div>
            )}
            <Buttons back={() => go(2)} lang={lang} disabled={busy || !consent.data} />
          </form>
        )}
      </section>
      <Aside lang={lang} needs={needs} shown={shown} />
    </div>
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

"use client";

import { Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { type Pick, pick, typeName } from "@/lib/text";

export interface Source {
  title: string;
  url?: string;
  checkedOn?: string;
  note?: string;
}

/** A version or a proposal as the server keeps it. Old versions may lack the later rules. */
export interface RuleSet {
  stateCode: string;
  openToPublic: boolean;
  rules: {
    name?: { en: string; hi: string };
    deposit?: { months: number; districts: string[] } | null;
    smallestFarmSqft?: number | null;
    tribalLandReview?: boolean;
    stampDutyPercent?: { standard: number; women: number } | null;
    registrationPercent?: number | null;
    papers?: { kind: string; for: string; en: string; hi: string }[];
    farmlandBuyers?: { en: string; hi: string } | null;
    reminders?: Partial<Record<(typeof USES)[number], { en: string[]; hi: string[] }>>;
    landChecks?: string;
    brokerWithoutRera?: string[];
    boundaryNeeded?: string[];
    registrationFormat?: { agent: string | null; project: string | null };
    officialLinks?: { for: string; en: string; hi: string; url: string }[];
    /** Set outside this page, with the leave of the register. */
    registerLook?: boolean;
  };
  sources: Source[];
  reviewedBy: string | null;
  effectiveFrom: string;
}

const BROKER_FREE = ["home", "flat", "building", "commercial_unit", "plot", "farmland"];
const USES = ["sale", "rent", "land", "project"] as const;
type ReminderKey = `${(typeof USES)[number]}${"En" | "Hi"}`;

type Row<T> = T & { row: string };
const row = <T,>(value: T): Row<T> => ({ ...value, row: crypto.randomUUID() });

export type Draft = Record<ReminderKey, string> & {
  /** The rules the draft was started from, so that one without a field here is not lost. */
  started: RuleSet["rules"];
  /** The state they are of. In another state nobody has seen them, so they do not go along. */
  startedIn: string;
  stateCode: string;
  open: boolean;
  nameEn: string;
  nameHi: string;
  depositMonths: string;
  depositDistricts: string;
  farmSqft: string;
  tribal: boolean;
  stampStandard: string;
  stampWomen: string;
  registration: string;
  farmEn: string;
  farmHi: string;
  landChecks: string;
  brokerFree: string[];
  boundaryPlot: boolean;
  boundaryFarm: boolean;
  agentPattern: string;
  projectPattern: string;
  papers: Row<{ kind: string; for: string; en: string; hi: string }>[];
  links: Row<{ for: string; en: string; hi: string; url: string }>[];
  sources: Row<{ title: string; url: string; checkedOn: string; note: string }>[];
  reviewedBy: string;
  effectiveFrom: string;
};

const written = (value: number | null | undefined) => (value == null ? "" : String(value));

export function toDraft(set?: RuleSet): Draft {
  const rules = set?.rules ?? {};
  const reminders = Object.fromEntries(
    USES.flatMap((use) => [
      [`${use}En`, rules.reminders?.[use]?.en.join("\n") ?? ""],
      [`${use}Hi`, rules.reminders?.[use]?.hi.join("\n") ?? ""],
    ]),
  ) as Record<ReminderKey, string>;
  return {
    ...reminders,
    started: rules,
    startedIn: set?.stateCode ?? "",
    stateCode: set?.stateCode ?? "",
    open: set?.openToPublic ?? false,
    nameEn: rules.name?.en ?? "",
    nameHi: rules.name?.hi ?? "",
    depositMonths: written(rules.deposit?.months),
    depositDistricts: rules.deposit?.districts.join(", ") ?? "",
    farmSqft: written(rules.smallestFarmSqft),
    tribal: rules.tribalLandReview ?? false,
    stampStandard: written(rules.stampDutyPercent?.standard),
    stampWomen: written(rules.stampDutyPercent?.women),
    registration: written(rules.registrationPercent),
    farmEn: rules.farmlandBuyers?.en ?? "",
    farmHi: rules.farmlandBuyers?.hi ?? "",
    landChecks: rules.landChecks ?? "both",
    brokerFree: rules.brokerWithoutRera ?? [],
    boundaryPlot: rules.boundaryNeeded?.includes("plot") ?? false,
    boundaryFarm: rules.boundaryNeeded?.includes("farmland") ?? false,
    agentPattern: rules.registrationFormat?.agent ?? "",
    projectPattern: rules.registrationFormat?.project ?? "",
    papers: (rules.papers ?? []).map(row),
    links: (rules.officialLinks ?? []).map(row),
    sources: (set?.sources ?? []).map((source) =>
      row({
        title: source.title,
        url: source.url ?? "",
        checkedOn: source.checkedOn ?? "",
        note: source.note ?? "",
      }),
    ),
    reviewedBy: set?.reviewedBy ?? "",
    effectiveFrom: set?.effectiveFrom ?? "",
  };
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
const number = (text: string) => (text === "" ? null : Number(text));

/** The body of a new version, without the reason. */
export function toVersion(draft: Draft) {
  const stateCode = draft.stateCode.trim().toUpperCase();
  return {
    stateCode,
    openToPublic: draft.open,
    rules: {
      ...(stateCode === draft.startedIn && draft.started),
      name: { en: draft.nameEn.trim(), hi: draft.nameHi.trim() },
      deposit: draft.depositMonths
        ? {
            months: Number(draft.depositMonths),
            districts: draft.depositDistricts
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean),
          }
        : null,
      smallestFarmSqft: number(draft.farmSqft),
      tribalLandReview: draft.tribal,
      stampDutyPercent:
        draft.stampStandard || draft.stampWomen
          ? { standard: Number(draft.stampStandard), women: Number(draft.stampWomen) }
          : null,
      registrationPercent: number(draft.registration),
      papers: draft.papers.map(({ row: _, ...paper }) => paper),
      farmlandBuyers: draft.farmEn || draft.farmHi ? { en: draft.farmEn, hi: draft.farmHi } : null,
      reminders: Object.fromEntries(
        USES.map((use) => [use, { en: lines(draft[`${use}En`]), hi: lines(draft[`${use}Hi`]) }]),
      ),
      landChecks: draft.landChecks,
      brokerWithoutRera: draft.brokerFree,
      boundaryNeeded: [...(draft.boundaryPlot ? ["plot"] : []), ...(draft.boundaryFarm ? ["farmland"] : [])],
      registrationFormat: { agent: draft.agentPattern || null, project: draft.projectPattern || null },
      officialLinks: draft.links.map(({ row: _, ...link }) => link),
    },
    sources: draft.sources.map(({ title, url, checkedOn, note }) => ({ title, url, checkedOn, ...(note && { note }) })),
    reviewedBy: draft.reviewedBy,
    effectiveFrom: draft.effectiveFrom,
  };
}

const choices = (t: Pick) => ({
  landChecks: {
    video: t("Live video, and a visit when a reviewer asks", "लाइव वीडियो, और जाँचकर्ता के माँगने पर विज़िट"),
    visit: t("Site visit", "मौके की विज़िट"),
    either: t("Either of the two", "दोनों में से कोई एक"),
    both: t("Both", "दोनों"),
    asked: t("One of the two, only when a reviewer asks", "दोनों में से एक, सिर्फ़ जाँचकर्ता के माँगने पर"),
  } as Record<string, string>,
  use: { land: t("Land", "ज़मीन"), building: t("Building", "इमारत") } as Record<string, string>,
  link: { land: t("Land record", "भूमि रिकॉर्ड"), rera: t("RERA", "रेरा") } as Record<string, string>,
});

function labels(t: Pick) {
  return {
    open: t("Open to the public", "सबके लिए खुला"),
    effectiveFrom: t("Starts on", "शुरू होने की तारीख"),
    reviewedBy: t("Lawyer who reviewed it", "जाँचने वाले वकील"),
    nameEn: t("Name of the state in English", "राज्य का नाम, अंग्रेज़ी में"),
    nameHi: t("Name of the state in Hindi", "राज्य का नाम, हिंदी में"),
    depositMonths: t("Most months of rent as deposit", "किराए की जमा राशि, ज़्यादा से ज़्यादा महीने"),
    depositDistricts: t("Districts where the deposit limit holds", "जिन ज़िलों में जमा की सीमा है"),
    farmSqft: t("Smallest farmland that can be registered (sq ft)", "सबसे छोटी खेती की ज़मीन जिसकी रजिस्ट्री हो (वर्ग फुट)"),
    tribal: t("Tribal land is looked at by staff", "आदिवासी ज़मीन कर्मचारी जाँचते हैं"),
    stampStandard: t("Stamp duty percent", "स्टांप शुल्क प्रतिशत"),
    stampWomen: t("Stamp duty percent for women", "महिलाओं के लिए स्टांप शुल्क प्रतिशत"),
    registration: t("Registration fee percent", "पंजीकरण शुल्क प्रतिशत"),
    papers: t("Papers a buyer asks for", "खरीदार जो कागज़ माँगता है"),
    farmEn: t("Who may buy farmland, in English", "खेती की ज़मीन कौन खरीद सकता है, अंग्रेज़ी में"),
    farmHi: t("Who may buy farmland, in Hindi", "खेती की ज़मीन कौन खरीद सकता है, हिंदी में"),
    saleEn: t("Reminders for a sale, in English", "बिक्री की याद दिलाने वाली बातें, अंग्रेज़ी में"),
    saleHi: t("Reminders for a sale, in Hindi", "बिक्री की याद दिलाने वाली बातें, हिंदी में"),
    rentEn: t("Reminders for rent, in English", "किराए की याद दिलाने वाली बातें, अंग्रेज़ी में"),
    rentHi: t("Reminders for rent, in Hindi", "किराए की याद दिलाने वाली बातें, हिंदी में"),
    landEn: t("Reminders for land, in English", "ज़मीन की याद दिलाने वाली बातें, अंग्रेज़ी में"),
    landHi: t("Reminders for land, in Hindi", "ज़मीन की याद दिलाने वाली बातें, हिंदी में"),
    projectEn: t("Reminders for a project, in English", "प्रोजेक्ट की याद दिलाने वाली बातें, अंग्रेज़ी में"),
    projectHi: t("Reminders for a project, in Hindi", "प्रोजेक्ट की याद दिलाने वाली बातें, हिंदी में"),
    landChecks: t("Live checks land needs", "ज़मीन के लिए कौन सी लाइव जाँच चाहिए"),
    boundary: t("Land that needs a drawn boundary", "जिस ज़मीन की सीमा खींचना ज़रूरी है"),
    brokerFree: t(
      "What a broker may offer without a RERA registration, outside projects",
      "प्रोजेक्ट के बाहर ब्रोकर रेरा पंजीकरण के बिना क्या दे सकता है",
    ),
    agentPattern: t("Pattern of an agent's RERA number", "एजेंट के रेरा नंबर का पैटर्न"),
    projectPattern: t("Pattern of a project's RERA number", "प्रोजेक्ट के रेरा नंबर का पैटर्न"),
    registerLook: t("The program may ask the state's register", "प्रोग्राम राज्य के रजिस्टर से पूछ सकता है"),
    links: t("Official places to look up a record", "रिकॉर्ड देखने के सरकारी पते"),
    sources: t("Sources and the date each was checked", "स्रोत और हर एक की जाँच की तारीख"),
  };
}

/** Every rule as a label and a readable value, for looking at one version or two side by side. */
export function ruleLines(set: RuleSet, lang: Language): [string, string][] {
  const t = pick(lang);
  const draft = toDraft(set);
  const names = labels(t);
  const picks = choices(t);
  const yes = (on: boolean) => (on ? t("Yes", "हाँ") : t("No", "नहीं"));
  const special: Partial<Record<keyof typeof names, string>> = {
    open: yes(draft.open),
    tribal: yes(draft.tribal),
    landChecks: picks.landChecks[draft.landChecks],
    brokerFree: draft.brokerFree.map((type) => typeName(lang, type)).join(", "),
    registerLook: yes(draft.started.registerLook ?? false),
    boundary: [draft.boundaryPlot && t("Plot", "प्लॉट"), draft.boundaryFarm && t("Farmland", "खेती की ज़मीन")]
      .filter(Boolean)
      .join(", "),
    papers: draft.papers.map((paper) => `${picks.use[paper.for]}: ${paper.kind}, ${paper.en}, ${paper.hi}`).join("\n"),
    links: draft.links.map((link) => `${picks.link[link.for]}: ${link.en}, ${link.hi}, ${link.url}`).join("\n"),
    sources: draft.sources
      .map((source) => [source.title, source.url, source.checkedOn, source.note].filter(Boolean).join(", "))
      .join("\n"),
  };
  return (Object.keys(names) as (keyof typeof names)[]).map((key) => [
    names[key],
    special[key] ?? String((draft as unknown as Record<string, string | number | boolean | null>)[key] ?? ""),
  ]);
}

/** What a state should have before it opens and is still empty. The server itself checks only the places. */
export function missing(draft: Draft, lang: Language): string[] {
  const names = labels(pick(lang));
  const empty = (
    [
      "nameEn",
      "nameHi",
      "reviewedBy",
      "effectiveFrom",
      "stampStandard",
      "registration",
      "saleEn",
      "saleHi",
      "rentEn",
      "rentHi",
      "landEn",
      "landHi",
    ] as const
  ).filter((key) => !draft[key].trim());
  const lists = (["papers", "links", "sources"] as const).filter((key) => !draft[key].length);
  return [...empty, ...lists].map((key) => names[key]);
}

export function RuleFields({
  lang,
  draft,
  set,
}: {
  lang: Language;
  draft: Draft;
  set: (next: Partial<Draft>) => void;
}) {
  const t = pick(lang);
  const names = labels(t);
  const picks = choices(t);
  type TextKey = { [K in keyof Draft]: Draft[K] extends string ? K : never }[keyof Draft];
  const text = (key: TextKey, more: { type?: string; required?: boolean; help?: string } = {}) => (
    <Field label={names[key as keyof typeof names]} help={more.help}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={more.type ?? "text"}
          step="any"
          min={more.type === "number" ? 0 : undefined}
          required={more.required}
          value={draft[key]}
          onChange={(event) => set({ [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const long = (key: TextKey, more: { required?: boolean; help?: string } = {}) => (
    <Field label={names[key as keyof typeof names]} help={more.help}>
      {(props) => (
        <textarea
          {...props}
          required={more.required}
          value={draft[key]}
          onChange={(event) => set({ [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const tick = (key: "open" | "tribal" | "boundaryPlot" | "boundaryFarm", label: string) => (
    <label className={ui.tick}>
      <input type="checkbox" checked={draft[key]} onChange={(event) => set({ [key]: event.target.checked })} />
      <span>{label}</span>
    </label>
  );
  const eachLine = t("One on each line", "हर पंक्ति में एक");
  return (
    <>
      <div className={ui.two}>
        {text("nameEn", { required: true })}
        {text("nameHi", { required: true })}
        {text("effectiveFrom", { type: "date", required: true })}
        {text("reviewedBy", { required: true })}
      </div>
      <div className={ui.two}>
        {text("depositMonths", { type: "number", help: t("Empty for no limit", "सीमा न हो तो खाली छोड़ें") })}
        {text("depositDistricts", { help: t("With commas", "कॉमा के साथ") })}
        {text("farmSqft", { type: "number" })}
        {text("registration", { type: "number" })}
        {text("stampStandard", { type: "number", required: draft.stampWomen !== "" })}
        {text("stampWomen", { type: "number", required: draft.stampStandard !== "" })}
      </div>
      {tick("tribal", names.tribal)}
      <Field label={names.landChecks}>
        {(props) => (
          <select {...props} value={draft.landChecks} onChange={(event) => set({ landChecks: event.target.value })}>
            {Object.entries(picks.landChecks).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <fieldset className={ui.group}>
        <legend>{names.boundary}</legend>
        {tick("boundaryPlot", t("Plot", "प्लॉट"))}
        {tick("boundaryFarm", t("Farmland", "खेती की ज़मीन"))}
      </fieldset>
      <fieldset className={ui.group}>
        <legend>{names.brokerFree}</legend>
        {BROKER_FREE.map((type) => (
          <label key={type} className={ui.tick}>
            <input
              type="checkbox"
              checked={draft.brokerFree.includes(type)}
              onChange={(event) =>
                set({
                  brokerFree: event.target.checked
                    ? [...draft.brokerFree, type]
                    : draft.brokerFree.filter((other) => other !== type),
                })
              }
            />
            <span>{typeName(lang, type)}</span>
          </label>
        ))}
      </fieldset>
      <Rows
        lang={lang}
        title={names.papers}
        add={t("Add a paper", "कागज़ जोड़ें")}
        rows={draft.papers}
        empty={{ kind: "", for: "land", en: "", hi: "" }}
        change={(papers) => set({ papers })}
        columns={[
          ["kind", t("Short code, never changed later", "छोटा कोड, बाद में नहीं बदलता"), { pattern: "[a-z0-9_]{2,40}" }],
          ["for", t("For", "किसके लिए"), { options: picks.use }],
          ["en", t("Paper in English", "कागज़ अंग्रेज़ी में"), {}],
          ["hi", t("Paper in Hindi", "कागज़ हिंदी में"), {}],
        ]}
      />
      {long("farmEn", { required: draft.farmHi !== "" })}
      {long("farmHi", { required: draft.farmEn !== "" })}
      <div className={ui.two}>
        {USES.map((use) => (
          <div key={use} className={ui.stack}>
            {long(`${use}En`, { help: eachLine })}
            {long(`${use}Hi`, { help: eachLine })}
          </div>
        ))}
      </div>
      <div className={ui.two}>
        {text("agentPattern", { help: t("Empty if not checked", "जाँच न हो तो खाली छोड़ें") })}
        {text("projectPattern", { help: t("Empty if not checked", "जाँच न हो तो खाली छोड़ें") })}
      </div>
      <Rows
        lang={lang}
        title={names.links}
        add={t("Add an address", "पता जोड़ें")}
        rows={draft.links}
        empty={{ for: "land", en: "", hi: "", url: "" }}
        change={(links) => set({ links })}
        columns={[
          ["for", t("For", "किसके लिए"), { options: picks.link }],
          ["en", t("Name in English", "नाम अंग्रेज़ी में"), {}],
          ["hi", t("Name in Hindi", "नाम हिंदी में"), {}],
          ["url", t("Web address", "वेब पता"), { type: "url" }],
        ]}
      />
      <Rows
        lang={lang}
        title={names.sources}
        add={t("Add a source", "स्रोत जोड़ें")}
        rows={draft.sources}
        empty={{ title: "", url: "", checkedOn: "", note: "" }}
        change={(sources) => set({ sources })}
        columns={[
          ["title", t("Source", "स्रोत"), {}],
          ["url", t("Source address", "स्रोत का पता"), { type: "url" }],
          ["checkedOn", t("Checked on", "जाँच की तारीख"), { type: "date" }],
        ]}
      />
      {tick("open", t("Open this state to the public", "यह राज्य सबके लिए खोलें"))}
    </>
  );
}

interface Kind {
  type?: string;
  pattern?: string;
  options?: Record<string, string>;
}

/** A list of small groups of fields, such as papers or sources. */
function Rows<T extends Record<string, string>>({
  lang,
  title,
  add,
  rows,
  empty,
  change,
  columns,
}: {
  lang: Language;
  title: string;
  add: string;
  rows: Row<T>[];
  empty: T;
  change: (rows: Row<T>[]) => void;
  columns: [keyof T & string, string, Kind][];
}) {
  const t = pick(lang);
  const put = (at: string, key: string, value: string) =>
    change(rows.map((item) => (item.row === at ? { ...item, [key]: value } : item)));
  return (
    <fieldset className={ui.group}>
      <legend>{title}</legend>
      {rows.map((item, index) => (
        <fieldset key={item.row} className={ui.group}>
          <legend>{`${title} ${index + 1}`}</legend>
          <div className={ui.two}>
            {columns.map(([key, label, kind]) => (
              <Field key={key} label={label}>
                {(props) =>
                  kind.options ? (
                    <select {...props} value={item[key]} onChange={(event) => put(item.row, key, event.target.value)}>
                      {Object.entries(kind.options).map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...props}
                      className={ui.input}
                      type={kind.type ?? "text"}
                      pattern={kind.pattern}
                      required
                      value={item[key]}
                      onChange={(event) => put(item.row, key, event.target.value)}
                    />
                  )
                }
              </Field>
            ))}
          </div>
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            onClick={() => change(rows.filter((other) => other.row !== item.row))}
          >
            {t("Remove", "हटाएँ")} {index + 1}
          </button>
        </fieldset>
      ))}
      <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => change([...rows, row(empty)])}>
        {add}
      </button>
    </fieldset>
  );
}

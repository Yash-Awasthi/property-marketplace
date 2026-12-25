"use client";

import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { area, day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { type ProgressEntry, type Registration, STAGES, stageName, type UnitType } from "../../../projects/[id]/shown";
import { ProjectList } from "./project-list";

interface Listing {
  version: number;
  unitTypes: (UnitType & { planMediaId: string | null })[];
  progress: ProgressEntry[];
  registrations: (Registration & { id: string })[];
  limits: { unitTypes: number; progress: number; registrations: number };
}

const text = (value: string | number | null) => (value === null ? "" : String(value));
const rupees = (paise: number | null) => (paise === null ? "" : (paise / 100).toLocaleString("en-IN"));

/** What a builder tells about a whole project. */
export function ProjectEditor({ lang, offer, reload }: { lang: Language; offer: OwnOffer; reload: () => void }) {
  const t = pick(lang);
  const path = `/offers/${offer.id}`;
  const { data, error, reload: again, setData } = useLoad<Listing>(`${path}/project`);
  if (error?.code === "SWITCHED_OFF") return null;
  if (!data) return <Waiting error={error} lang={lang} retry={again} />;

  // Terms saved on this page raise the version too.
  const headers = () => ({ "if-match": `"${Math.max(data.version, offer.version)}"` });
  const onSaved = (reply: unknown) => {
    setData(reply as Listing);
    reload();
  };
  const shared = { lang, headers, onSaved };
  const pictures = (kinds: string[]) =>
    offer.media
      .filter((item) => kinds.includes(item.kind))
      .map((item, at) => ({
        value: item.id,
        label: item.label ?? t(`Picture ${at + 1}`, `चित्र ${at + 1}`),
        picture: item.variants[0]?.url,
      }));

  return (
    <section className={ui.section} id="project">
      <h2>{t("About the project", "प्रोजेक्ट के बारे में")}</h2>
      <p className={ui.lead}>
        {t(
          "Buyers compare these on the page of the project. Each price is shown with the day you last changed it.",
          "खरीदार इन्हें प्रोजेक्ट के पेज पर मिलाकर देखते हैं। हर कीमत उस दिन के साथ दिखती है जब आपने उसे पिछली बार बदला।",
        )}{" "}
        <a href={`/${lang}/projects/${offer.propertyId}`}>{t("See the page", "पेज देखें")}</a>
      </p>

      <ProjectList
        {...shared}
        title={t("Unit types", "यूनिट के प्रकार")}
        add={t("Add a unit type", "यूनिट का प्रकार जोड़ें")}
        path={`${path}/project/unit-types`}
        full={data.unitTypes.length >= data.limits.unitTypes}
        inputs={[
          { key: "name", label: t("Name, such as 2 BHK type A", "नाम, जैसे 2 BHK टाइप A"), required: true },
          { key: "bedrooms", label: t("Bedrooms", "बेडरूम"), type: "number" },
          {
            key: "carpetSqft",
            label: t("Carpet area in square feet", "कार्पेट क्षेत्रफल, वर्ग फुट में"),
            type: "number",
            required: true,
          },
          { key: "builtUpSqft", label: t("Built-up area in square feet", "बिल्ट-अप क्षेत्रफल, वर्ग फुट में"), type: "number" },
          {
            key: "pricePaise",
            label: t("Price", "कीमत"),
            type: "money",
            help: t("Empty: buyers are told to ask", "खाली छोड़ें तो खरीदार से पूछने को कहा जाएगा"),
          },
          { key: "unitsTotal", label: t("Units of this type", "इस प्रकार की कुल यूनिट"), type: "number" },
          { key: "unitsLeft", label: t("Units left", "बची यूनिट"), type: "number" },
          { key: "planMediaId", label: t("Plan", "प्लान"), type: "select", options: pictures(["floor_plan", "photo"]) },
        ]}
        items={data.unitTypes.map((type) => ({
          id: type.id,
          title: type.name,
          about: `${area(type.carpetSqft, lang)}, ${
            type.pricePaise === null
              ? t("no price", "कीमत नहीं")
              : `${money(type.pricePaise, lang)} (${day(type.priceOn!, lang)})`
          }`,
          values: {
            name: type.name,
            bedrooms: text(type.bedrooms),
            carpetSqft: text(type.carpetSqft),
            builtUpSqft: text(type.builtUpSqft),
            pricePaise: rupees(type.pricePaise),
            unitsTotal: text(type.unitsTotal),
            unitsLeft: text(type.unitsLeft),
            planMediaId: type.planMediaId ?? "",
          },
        }))}
      />

      <ProjectList
        {...shared}
        title={t("Building work", "निर्माण कार्य")}
        add={t("Add progress", "प्रगति जोड़ें")}
        path={`${path}/project/progress`}
        full={data.progress.length >= data.limits.progress}
        inputs={[
          {
            key: "stage",
            label: t("Stage", "चरण"),
            type: "select",
            required: true,
            options: STAGES.map((stage) => ({ value: stage, label: stageName(lang, stage) })),
          },
          { key: "percent", label: t("Percent done", "कितने प्रतिशत पूरा"), type: "number" },
          { key: "happenedOn", label: t("Date", "तारीख"), type: "date", required: true },
          { key: "note", label: t("Note", "टिप्पणी"), type: "long" },
          {
            key: "mediaIds",
            label: t("Photos of this work", "इस काम की फ़ोटो"),
            type: "photos",
            help: t("Add photos to the offer first.", "पहले प्रस्ताव में फ़ोटो जोड़ें।"),
            options: pictures(["photo", "photo_360"]),
          },
        ]}
        items={data.progress.map((entry) => ({
          id: entry.id,
          title: `${stageName(lang, entry.stage)}, ${day(entry.happenedOn, lang)}`,
          about: entry.note ?? "",
          values: {
            stage: entry.stage,
            percent: text(entry.percent),
            happenedOn: entry.happenedOn,
            note: entry.note ?? "",
            mediaIds: entry.photos.map((photo) => photo.id),
          },
        }))}
      />

      <ProjectList
        {...shared}
        title={t("RERA registrations", "रेरा पंजीकरण")}
        add={t("Add a registration", "पंजीकरण जोड़ें")}
        path={`${path}/project/registrations`}
        full={data.registrations.length >= data.limits.registrations}
        inputs={[
          { key: "number", label: t("Registration number", "पंजीकरण नंबर"), required: true },
          { key: "covers", label: t("What it covers, such as Tower A", "किसके लिए है, जैसे टावर A") },
          { key: "endsOn", label: t("Valid until", "कब तक मान्य"), type: "date" },
        ]}
        items={data.registrations.map((row) => ({
          id: row.id,
          title: row.number,
          about: [
            row.covers,
            row.endsOn && day(row.endsOn, lang),
            row.checked ? t("checked", "जाँचा गया") : t("not checked", "जाँचा नहीं गया"),
          ]
            .filter(Boolean)
            .join(", "),
          values: { number: row.number, covers: row.covers ?? "", endsOn: row.endsOn ?? "" },
        }))}
      />
    </section>
  );
}

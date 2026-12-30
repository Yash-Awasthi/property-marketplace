"use client";

import { useCallback, useEffect, useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import { TroubleFrame } from "@/components/trouble";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { day, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";

interface Asked {
  kind: "lawyer" | "surveyor";
  status: string;
  facts: {
    name: string;
    language: string;
    property?: {
      type: string;
      areaSqft: number;
      locality: string;
      localityHi?: string | null;
      district: string;
      districtHi?: string | null;
    };
  };
  answerEndsAt: string;
  buyer: { phone: string | null; email: string | null } | null;
}

/** A partner has no account: the token after "#" in the link is the proof. */
export function ExpertRequest({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [data, setData] = useState<Asked | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const open = useCallback(
    (key: string) =>
      run(async () => setData(await api<Asked>("/referrals/link", { method: "POST", body: { token: key } }))),
    [run],
  );
  useEffect(() => {
    const key = location.hash.slice(1);
    setToken(key);
    if (key) void open(key);
  }, [open]);
  const answer = (accept: boolean) =>
    run(async () => setData(await api<Asked>("/referrals/answer", { method: "POST", body: { token, accept } })));

  const dead = token === "" || error?.code === "NOT_FOUND" || error?.code === "WRONG_STEP";
  if (dead) {
    return (
      <TroubleFrame scene="ended">
        <h1>{t("This link does not work", "यह लिंक काम नहीं करता")}</h1>
        <p className={ui.lead}>
          {t("It has ended, or the request was taken back.", "यह समाप्त हो गया है, या अनुरोध वापस ले लिया गया।")}
        </p>
      </TroubleFrame>
    );
  }
  if (!data) {
    return (
      <>
        <h1>{t("A request for your help", "आपसे मदद का अनुरोध")}</h1>
        {error ? (
          <Problem error={error} lang={lang} retry={() => open(token!)} />
        ) : (
          <Waiting lang={lang} error={null} retry={() => open(token!)} />
        )}
      </>
    );
  }
  const { facts, buyer } = data;
  return (
    <>
      <h1>{t("A request for your help", "आपसे मदद का अनुरोध")}</h1>
      <p className={ui.lead}>
        {data.kind === "lawyer"
          ? t(`${facts.name} asks for a lawyer.`, `${facts.name} को वकील की ज़रूरत है।`)
          : t(`${facts.name} asks for a surveyor.`, `${facts.name} को सर्वेयर की ज़रूरत है।`)}
      </p>
      <dl className={`${ui.facts} ${ui.section}`}>
        <div>
          <dt>{t("Language", "भाषा")}</dt>
          <dd>{facts.language === "hi" ? "हिन्दी" : "English"}</dd>
        </div>
        {facts.property && (
          <div>
            <dt>{t("Property", "संपत्ति")}</dt>
            <dd>
              {typeName(lang, facts.property.type)}, {sizeOf(facts.property, lang)},{" "}
              {(lang === "hi" && facts.property.localityHi) || facts.property.locality},{" "}
              {(lang === "hi" && facts.property.districtHi) || facts.property.district}
            </dd>
          </div>
        )}
        <div>
          <dt>{t("Answer by", "जवाब दें")}</dt>
          <dd>{day(data.answerEndsAt, lang)}</dd>
        </div>
      </dl>
      <Problem error={error} lang={lang} />
      {data.status === "requested" && (
        <>
          <p>
            {t(
              "You see the phone number and email of this person after you accept.",
              "हाँ कहने के बाद आपको इनका फ़ोन नंबर और ईमेल दिखेगा।",
            )}
          </p>
          <div className={ui.row}>
            <button type="button" className={ui.button} disabled={busy} onClick={() => answer(true)}>
              {t("Accept", "स्वीकार करें")}
            </button>
            <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={() => answer(false)}>
              {t("Decline", "मना करें")}
            </button>
          </div>
        </>
      )}
      {data.status === "declined" && (
        <p role="status">{t("You declined this request.", "आपने इस अनुरोध को मना कर दिया।")}</p>
      )}
      {data.status === "accepted" && (
        <section role="status">
          <h2>{t("Contact them", "इनसे संपर्क करें")}</h2>
          {buyer?.phone && (
            <p>
              <a href={`tel:${buyer.phone}`}>{buyer.phone}</a>
            </p>
          )}
          {buyer?.email && (
            <p>
              <a href={`mailto:${buyer.email}`}>{buyer.email}</a>
            </p>
          )}
        </section>
      )}
    </>
  );
}

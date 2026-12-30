"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

interface NomineeData {
  name: string;
  relation: string;
  contact: string;
}

export function Nominee({ lang }: { lang: Language }) {
  const { data, error, reload } = useLoad<{ nominee: NomineeData | null }>("/me/nominee");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return <NomineeForm key={JSON.stringify(data.nominee)} lang={lang} saved={data.nominee} reload={reload} />;
}

function NomineeForm({ lang, saved, reload }: { lang: Language; saved: NomineeData | null; reload: () => void }) {
  const t = pick(lang);
  const [form, setForm] = useState(saved ?? { name: "", relation: "", contact: "" });
  const { busy, error, run } = useAction();
  const field = (key: keyof NomineeData, label: string, maxLength: number) => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          required
          maxLength={maxLength}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const save = (event: FormEvent) => {
    event.preventDefault();
    const { name, relation, contact } = form;
    return run(async () => {
      await api("/me/nominee", { method: "PUT", body: { name, relation, contact } });
      reload();
    });
  };
  return (
    <section className={ui.section} id="nominee">
      <h2>{t("Your nominee", "आपका नामित व्यक्ति")}</h2>
      <p className={ui.lead}>
        {t(
          "This person may use your data rights if you die or cannot act yourself. Tell them that you chose them. Nobody else sees this.",
          "आपकी मृत्यु होने या आपके असमर्थ होने पर यह व्यक्ति आपके डेटा अधिकार इस्तेमाल कर सकता है। उन्हें बता दें कि आपने उन्हें चुना है। यह किसी और को नहीं दिखता।",
        )}
      </p>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {field("name", t("Nominee’s name", "नामित व्यक्ति का नाम"), 80)}
          {field("relation", t("Relation to you", "आपसे रिश्ता"), 60)}
          {field("contact", t("Their mobile number or email", "उनका मोबाइल नंबर या ईमेल"), 120)}
        </div>
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy}>
            {saved ? t("Change the nominee", "नामित व्यक्ति बदलें") : t("Save the nominee", "नामित व्यक्ति सहेजें")}
          </button>
          {saved && (
            <button
              type="button"
              data-hold=""
              className={`${ui.button} ${ui.danger}`}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api("/me/nominee", { method: "DELETE" });
                  reload();
                })
              }
            >
              {t("Remove the nominee", "नामित व्यक्ति हटाएँ")}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { ask } from "@/lib/ask";
import { priceRange } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, roleName } from "@/lib/text";

interface Other {
  id: string;
  name: string;
  role: string;
  intent: string;
  pricePaise: number;
}

/** Everybody else who offers the property. Only its proven owner sees this. */
export function Others({ lang, propertyId }: { lang: Language; propertyId: string }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ proven: boolean; items: Other[] }>(`/properties/${propertyId}/other-offers`);
  const { busy, error, run } = useAction();
  const [done, setDone] = useState("");
  if (!data?.proven) return null;
  const results: Record<string, string> = {
    taken_down: t(
      "The offer of the broker is hidden, and they were told.",
      "ब्रोकर का प्रस्ताव छिपा दिया गया और उन्हें बताया गया।",
    ),
    hidden: t(
      "The offer is hidden. Our staff now check that the power of attorney has ended.",
      "प्रस्ताव छिपा दिया गया। हमारे कर्मचारी जाँचेंगे कि मुख्तारनामा खत्म हो चुका है।",
    ),
    asked: t(
      "Our staff will look at the contract with the builder. The offer stays until then.",
      "हमारे कर्मचारी बिल्डर के साथ अनुबंध देखेंगे। तब तक प्रस्ताव रहेगा।",
    ),
  };
  const takeDown = async (other: Other) =>
    (await ask(
      t(`Stop ${other.name} from offering your property?`, `${other.name} को आपकी संपत्ति दिखाने से रोकें?`),
      t("Yes, stop them", "हाँ, रोकें"),
    )) &&
    run(async () => {
      const path = `/properties/${propertyId}/other-offers/${other.id}/take-down`;
      const { result } = await api<{ result: string }>(path, { method: "POST", body: {} });
      setDone(results[result] ?? "");
      reload();
    });
  return (
    <section className={ui.section} id="others">
      <h2>{t("Others who offer this property", "इस संपत्ति के दूसरे विक्रेता")}</h2>
      <Problem error={error} lang={lang} />
      <p role="status">{done}</p>
      {data.items.length === 0 ? (
        <p>{t("Nobody else offers it.", "और कोई इसे नहीं दिखा रहा।")}</p>
      ) : (
        <ul className={ui.items}>
          {data.items.map((other) => (
            <li key={other.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <span>
                  <strong>{other.name}</strong>, {roleName(lang, other.role)},{" "}
                  {priceRange(other.pricePaise, other.pricePaise, lang, other.intent === "rent")}
                </span>
                {other.role !== "owner" && (
                  <button
                    type="button"
                    className={`${ui.button} ${ui.danger}`}
                    disabled={busy}
                    onClick={() => takeDown(other)}
                  >
                    {other.role === "builder" ? t("Object", "आपत्ति करें") : t("Take down", "हटाएँ")}
                    <span className={ui.hidden}> {other.name}</span>
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

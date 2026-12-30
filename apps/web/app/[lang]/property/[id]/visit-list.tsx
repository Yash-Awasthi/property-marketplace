import ui from "@/components/ui.module.css";
import { isBusiness } from "@/lib/commercial";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./property.module.css";

const LAND = [
  [
    "Walk all the corners with the seller and match them with the drawing.",
    "विक्रेता के साथ सभी कोनों पर जाएँ और उन्हें नक्शे से मिलाएँ।",
  ],
  ["Ask a neighbour whose land this is.", "पड़ोसी से पूछें कि यह ज़मीन किसकी है।"],
  ["See the road in: how wide it is, and whether it is public.", "रास्ता देखें: कितना चौड़ा है और सरकारी है या नहीं।"],
  ["Match the khasra number on the papers with the patwari's map.", "कागज़ का खसरा नंबर पटवारी के नक्शे से मिलाएँ।"],
  ["Look for power lines, drains or a stream across it.", "देखें कि ऊपर से बिजली की लाइन या बीच से नाला तो नहीं जाता।"],
  ["Ask where the water stands after heavy rain.", "पूछें कि तेज़ बारिश में पानी कहाँ भरता है।"],
] as const;

const HOME = [
  ["Run every tap and flush, and ask the hours of water.", "हर नल और फ़्लश चलाकर देखें, और पानी आने का समय पूछें।"],
  ["Look for damp on ceilings and outer walls.", "छत और बाहरी दीवारों पर सीलन देखें।"],
  ["Open and close every door and window.", "हर दरवाज़ा और खिड़की खोलकर बंद करें।"],
  ["See the exact place for parking.", "पार्किंग की सही जगह देखें।"],
  ["Check the phone signal in each room.", "हर कमरे में फ़ोन का सिग्नल जाँचें।"],
] as const;

const BUY = [
  ["Ask for the last power, water and tax bills.", "बिजली, पानी और टैक्स के पिछले बिल माँगें।"],
  ["Ask the society about dues and planned repairs.", "सोसाइटी से बकाया और होने वाली मरम्मत के बारे में पूछें।"],
] as const;

const RENT = [
  ["Photograph damage that is already there.", "पहले से मौजूद टूट-फूट की फ़ोटो लें।"],
  ["Write down the meter reading.", "मीटर की रीडिंग लिख लें।"],
  ["Agree who pays for which repairs.", "तय करें कि कौन सी मरम्मत का खर्च किसका होगा।"],
] as const;

const BUSINESS = [
  ["Ask the power load and whether it can be raised.", "बिजली का लोड पूछें और यह भी कि बढ़ सकता है या नहीं।"],
  ["Ask whether your kind of work is allowed here.", "पूछें कि आपका काम यहाँ करने की अनुमति है या नहीं।"],
  ["See where goods come in and customers park.", "देखें कि माल कहाँ से आएगा और ग्राहक कहाँ गाड़ी रखेंगे।"],
  ["Visit once at your busiest hour.", "एक बार अपने सबसे व्यस्त समय पर जाकर देखें।"],
] as const;

/** What to look at on the spot. src/property.ts keeps the ticks on this device. */
export function VisitList({ lang, id, type, rent }: { lang: Language; id: string; type: string; rent: boolean }) {
  const t = pick(lang);
  const list =
    type === "plot" || type === "farmland"
      ? LAND
      : isBusiness(type)
        ? [...BUSINESS, ...(rent ? RENT : BUY.slice(0, 1))]
        : [...HOME, ...(rent ? RENT : BUY)];
  return (
    <section className={ui.section} id="visit">
      <h2>{t("When you visit", "जब देखने जाएँ")}</h2>
      <p className={ui.help}>
        {t("Tick as you go. The list stays on this device.", "देखते हुए निशान लगाएँ। यह सूची इसी डिवाइस पर रहती है।")}
      </p>
      <ul className={styles.visit} data-visit-list={id}>
        {list.map(([en, hi], index) => (
          <li key={en}>
            <label className={ui.tick}>
              <input type="checkbox" value={index} />
              <span>{t(en, hi)}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

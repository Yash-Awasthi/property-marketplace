import { Scene } from "@/components/scene";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./list.module.css";

const NAMES: [string, string][] = [
  ["What", "क्या"],
  ["Where", "कहाँ"],
  ["Details", "जानकारी"],
];

/** The three steps. The ones behind can be opened again. */
export function Steps({ lang, step, go }: { lang: Language; step: number; go: (step: number) => void }) {
  const t = pick(lang);
  return (
    <ol className={styles.steps} aria-label={t("Steps", "चरण")}>
      {NAMES.map((name, index) => (
        <li
          key={name[0]}
          data-done={index + 1 < step || undefined}
          aria-current={index + 1 === step ? "step" : undefined}
        >
          {index + 1 < step ? (
            <button type="button" onClick={() => go(index + 1)}>
              {t(...name)}
            </button>
          ) : (
            t(...name)
          )}
        </li>
      ))}
    </ol>
  );
}

export interface Shown {
  title: string;
  size: string;
  address: string;
}

/** What this step still asks for, and the listing as it grows. */
export function Aside({
  lang,
  needs,
  shown,
}: {
  lang: Language;
  needs: [name: string, done: boolean][];
  shown: Shown;
}) {
  const t = pick(lang);
  return (
    <aside className={styles.side}>
      <section>
        <h2>{t("This step needs", "इस चरण में चाहिए")}</h2>
        <ul className={styles.todo}>
          {needs.map(([name, done]) => (
            <li key={name} data-open={!done || undefined}>
              {name}
              <span className={ui.hidden}>{done ? t(": given", ": भरा गया") : t(": missing", ": बाकी")}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>{t("Your listing so far", "अब तक की लिस्टिंग")}</h2>
        <div className={styles.card}>
          <div className={styles.photo}>
            <div>
              <Scene name="empty" />
            </div>
          </div>
          <p className={styles.price}>{t("Price and photos come next", "कीमत और फ़ोटो इसके बाद")}</p>
          <p>
            <strong>{shown.title}</strong>
          </p>
          {shown.size && <p>{shown.size}</p>}
          {shown.address && <p className={styles.soft}>{shown.address}</p>}
        </div>
      </section>
    </aside>
  );
}

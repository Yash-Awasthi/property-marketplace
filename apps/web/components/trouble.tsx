import type { ReactNode } from "react";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import { Scene, type SceneName } from "./scene";
import styles from "./trouble.module.css";
import ui from "./ui.module.css";

export type Trouble = "missing" | "signed_out" | "not_allowed" | "too_many" | "fault" | "busy";

const SCENES: Record<Trouble, SceneName> = {
  missing: "empty",
  signed_out: "gate",
  not_allowed: "wall",
  too_many: "crowd",
  fault: "broken",
  busy: "building",
};

/** A drawing beside what happened and the way on. */
export function TroubleFrame({ scene, children }: { scene: SceneName; children: ReactNode }) {
  return (
    <div className={styles.trouble}>
      <div className={styles.drawing}>
        <Scene name={scene} />
      </div>
      <div className={styles.words}>{children}</div>
    </div>
  );
}

/** What went wrong with a page, whose fault it is and what to do now. `again` is the address of the same page. */
export function TroublePage({ lang, kind, again }: { lang: Language; kind: Trouble; again: string }) {
  const t = pick(lang);
  const texts: Record<Trouble, [string, string]> = {
    missing: [
      t("This page does not exist", "यह पेज मौजूद नहीं है"),
      t("It may have been removed, or the address has a mistake.", "शायद इसे हटा दिया गया है, या पते में गलती है।"),
    ],
    signed_out: [
      t("Sign in to see this page", "यह पेज देखने के लिए साइन इन करें"),
      t("You are not signed in, or your last sign-in has ended.", "आप साइन इन नहीं हैं, या पिछला साइन इन खत्म हो गया है।"),
    ],
    not_allowed: [
      t("You cannot open this page", "आप यह पेज नहीं खोल सकते"),
      t(
        "It belongs to somebody else, or your account may not do this now.",
        "यह किसी और का है, या आपका खाता अभी यह नहीं कर सकता।",
      ),
    ],
    too_many: [
      t("Too many requests", "बहुत ज़्यादा अनुरोध"),
      t(
        "Many pages were opened from your connection in a short time. Wait a minute and try again.",
        "आपके कनेक्शन से थोड़े समय में बहुत पेज खोले गए। एक मिनट रुककर फिर कोशिश करें।",
      ),
    ],
    fault: [
      t("This page could not be shown", "यह पेज नहीं दिखाया जा सका"),
      t(
        "The fault is on our side. Nothing you saved is lost. Please try again in a minute.",
        "गड़बड़ी हमारी तरफ़ है। आपका सहेजा हुआ कुछ भी नहीं खोया। एक मिनट बाद फिर कोशिश करें।",
      ),
    ],
    busy: [
      t("We are working on the site", "साइट पर काम चल रहा है"),
      t("It will be back soon. Nothing you saved is lost.", "यह जल्द ही लौटेगी। आपका सहेजा हुआ कुछ भी नहीं खोया।"),
    ],
  };
  const [heading, text] = texts[kind];
  return (
    <TroubleFrame scene={SCENES[kind]}>
      <h1>{heading}</h1>
      <p className={ui.lead}>{text}</p>
      {kind === "missing" && (
        <form className={styles.find} action={`/${lang}/search`}>
          <input
            className={ui.input}
            name="place"
            type="search"
            enterKeyHint="search"
            autoCorrect="off"
            spellCheck={false}
            aria-label={t("Locality or village", "इलाका या गाँव")}
            placeholder={t("Locality or village", "इलाका या गाँव")}
          />
          <button type="submit" className={ui.button}>
            <Icon name="magnifying-glass" />
            {t("Search", "खोजें")}
          </button>
        </form>
      )}
      <p className={styles.next}>
        {kind === "missing" ? (
          <a className={ui.go} href={`/${lang}/search`}>
            <Icon name="house" />
            {t("Search properties", "संपत्ति खोजें")}
          </a>
        ) : kind === "signed_out" ? (
          <a className={ui.button} href={`/${lang}/sign-in?next=${encodeURIComponent(again)}`}>
            <Icon name="sign-in" />
            {t("Sign in", "साइन इन")}
          </a>
        ) : (
          kind !== "not_allowed" && (
            <a className={ui.button} href={again}>
              {t("Try again", "फिर कोशिश करें")}
            </a>
          )
        )}
        {kind !== "busy" && (
          <a className={ui.go} href={`/${lang}`}>
            {t("Go to the first page", "पहले पेज पर जाएँ")}
          </a>
        )}
        {kind !== "busy" && (
          <a className={ui.go} href={`/${lang}/help`}>
            {t("Help", "मदद")}
          </a>
        )}
      </p>
    </TroubleFrame>
  );
}

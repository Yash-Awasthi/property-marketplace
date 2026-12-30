import { Component, type ReactNode } from "react";
import { reportFault } from "@/lib/page-fault";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import ui from "./ui.module.css";

interface Props {
  lang: Language;
  children: ReactNode;
}

/** Around the main part of a page. Without it, a fault or a file that does not load leaves nothing on the screen. */
export class Guard extends Component<Props, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });

  override componentDidCatch(error: unknown) {
    reportFault(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const t = pick(this.props.lang);
    return (
      <div role="alert" className={ui.stack} style={{ justifyItems: "start" }}>
        <h1>{t("This page could not be shown", "यह पेज नहीं दिखाया जा सका")}</h1>
        <p className={ui.lead}>
          {t(
            "The fault is on our side. Nothing you saved is lost. Please try again in a minute.",
            "गड़बड़ी हमारी तरफ़ है। आपका सहेजा हुआ कुछ भी नहीं खोया। एक मिनट बाद फिर कोशिश करें।",
          )}
        </p>
        <button type="button" className={ui.button} onClick={() => location.reload()}>
          {t("Try again", "फिर कोशिश करें")}
        </button>
      </div>
    );
  }
}

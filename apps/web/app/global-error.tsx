"use client";

import { useEffect } from "react";
import ui from "@/components/ui.module.css";
import { reportFault } from "@/lib/page-fault";
import "./globals.css";

/** A fault in the frame of the site. The language is not known for sure here, so both are shown. */
export default function GlobalFault({ error }: { error: Error }) {
  useEffect(() => reportFault(error), [error]);
  return (
    <html lang="en">
      <body>
        <main className={`${ui.page} ${ui.narrow}`}>
          <h1>This page could not be shown</h1>
          <p className={ui.lead}>The fault is on our side. Please try again in a minute.</p>
          <div lang="hi">
            <h2>यह पेज नहीं दिखाया जा सका</h2>
            <p>गड़बड़ी हमारी तरफ़ है। एक मिनट बाद फिर कोशिश करें।</p>
          </div>
          <p className={ui.row}>
            <button type="button" className={ui.button} onClick={() => location.reload()}>
              Try again / फिर कोशिश करें
            </button>
          </p>
        </main>
      </body>
    </html>
  );
}

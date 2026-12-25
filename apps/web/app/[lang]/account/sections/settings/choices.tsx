"use client";

import { useEffect, useState } from "react";
import { Choices, Problem, Waiting } from "@/components/forms";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export function Alerts({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload, setData } = useLoad<{ topics: Record<string, string[]> }>("/me/notification-choices");
  const features = useLoad<{ pushKey: string | null }>("/features");
  const [push, setPush] = useState<"unknown" | "off" | "on" | "refused" | "unsupported" | "failed">("unknown");
  const action = useAction();
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setPush("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setPush("refused");
      return;
    }
    navigator.serviceWorker.getRegistration().then(async (registration) => {
      setPush((await registration?.pushManager.getSubscription()) ? "on" : "off");
    });
  }, []);
  const pushKey = features.data?.pushKey;
  const topics: [string, string][] = [
    ["security", t("Security", "सुरक्षा")],
    ["messages", t("Messages and calls", "संदेश और कॉल")],
    ["visits", t("Visits", "विज़िट")],
    ["offers", t("My offers", "मेरे प्रस्ताव")],
    ["alerts", t("Saved searches", "सहेजी हुई खोजें")],
    ["complaints", t("Reports", "शिकायतें")],
  ];
  const channels: [string, string][] = [
    ["site", t("On this site", "इस साइट पर")],
    // Without keys nothing is sent, so the choice is not offered.
    ...(pushKey ? [["browser", t("Browser", "ब्राउज़र")] as [string, string]] : []),
    ["sms", "SMS"],
    ["email", t("Email", "ईमेल")],
  ];
  const allow = () =>
    action.run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        setPush("refused");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: pushKey!,
        });
        const { endpoint, keys } = subscription.toJSON();
        await api("/me/push-subscriptions", { method: "POST", body: { endpoint, keys } });
        setPush("on");
      } catch (problem) {
        if (problem instanceof ApiError) throw problem;
        setPush("failed");
      }
    });
  return (
    <section className={ui.section}>
      <h2>{t("How to tell you", "आपको कैसे बताएँ")}</h2>
      <p className={ui.help}>
        {t(
          "Security notices always show on this site, and SMS or email stays on for them.",
          "सुरक्षा सूचनाएँ इस साइट पर हमेशा दिखती हैं, और उनके लिए एसएमएस या ईमेल चालू रहता है।",
        )}
      </p>
      {pushKey && (push === "off" || push === "failed") && (
        <div>
          <p className={ui.help}>
            {t(
              "Browser notices reach only the browsers where you allowed them.",
              "ब्राउज़र सूचनाएँ केवल उन्हीं ब्राउज़रों में आती हैं जहाँ आपने अनुमति दी है।",
            )}
          </p>
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={action.busy} onClick={allow}>
            {t("Allow notices in this browser", "इस ब्राउज़र में सूचनाएँ आने दें")}
          </button>
        </div>
      )}
      {pushKey && (push === "refused" || push === "unsupported" || push === "failed") && (
        <p role="status">
          {push === "refused"
            ? t(
                "The browser refused. You can change this in its site settings.",
                "ब्राउज़र ने मना किया। आप इसे उसकी साइट सेटिंग में बदल सकते हैं।",
              )
            : push === "unsupported"
              ? t("This browser cannot show notices.", "यह ब्राउज़र सूचनाएँ नहीं दिखा सकता।")
              : t("Notices could not be turned on in this browser.", "इस ब्राउज़र में सूचनाएँ चालू नहीं हो सकीं।")}
        </p>
      )}
      <Problem error={action.error} lang={lang} />
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <Scroll label={t("How to tell you", "आपको कैसे बताएँ")}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">{t("About", "किस बारे में")}</th>
                {channels.map(([key, name]) => (
                  <th key={key} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {topics.map(([topic, name]) => (
                <tr key={topic}>
                  <th scope="row">{name}</th>
                  {channels.map(([channel, channelName]) => (
                    <td key={channel}>
                      <input
                        type="checkbox"
                        style={{ width: 22, height: 22 }}
                        aria-label={`${name}: ${channelName}`}
                        checked={data.topics[topic]?.includes(channel) ?? false}
                        // Security notices on the site always stay on.
                        disabled={action.busy || (topic === "security" && channel === "site")}
                        onChange={async (event) => {
                          const choices = [{ topic, channel, enabled: event.target.checked }];
                          const next = await action.run(() =>
                            api<{ topics: Record<string, string[]> }>("/me/notification-choices", {
                              method: "PUT",
                              body: { choices },
                            }),
                          );
                          if (next) setData(next);
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </section>
  );
}

export function Consents({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: { purpose: string; answer: "yes" | "no" | "not_asked" }[] }>(
    "/me/consents",
  );
  const { busy, error, run } = useAction();
  const names: Record<string, string> = {
    alerts: t("Tell me about properties that match my searches", "मेरी खोज से मेल खाती संपत्तियों के बारे में बताएँ"),
    marketing: t("Tell me about new services", "नई सेवाओं के बारे में बताएँ"),
  };
  return (
    <section className={ui.section}>
      <h2>{t("Privacy choices", "निजता के विकल्प")}</h2>
      <Problem error={error} lang={lang} />
      {data?.items
        .filter((item) => names[item.purpose])
        .map((item) => (
          <Choices
            key={item.purpose}
            label={names[item.purpose]!}
            help={
              item.answer === "not_asked"
                ? t(
                    "You have not answered yet. Until then it counts as no.",
                    'आपने अभी जवाब नहीं दिया है। तब तक इसे "नहीं" माना जाता है।',
                  )
                : undefined
            }
            value={item.answer === "not_asked" ? null : item.answer}
            options={[
              ["yes", t("Yes", "हाँ")],
              ["no", t("No", "नहीं")],
            ]}
            onChange={(answer) => {
              if (busy) return;
              run(async () => {
                await api("/me/consents", {
                  method: "POST",
                  body: { purpose: item.purpose, given: answer === "yes" },
                });
                reload();
              });
            }}
          />
        ))}
    </section>
  );
}

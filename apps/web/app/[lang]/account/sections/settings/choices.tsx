"use client";

import { useEffect, useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export function Alerts({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload, setData } = useLoad<{ topics: Record<string, string[]> }>("/me/notification-choices");
  const features = useLoad<{ pushKey: string | null }>("/features");
  const [push, setPush] = useState<"unknown" | "off" | "on" | "refused">("unknown");
  const action = useAction();
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    navigator.serviceWorker.getRegistration().then(async (registration) => {
      setPush((await registration?.pushManager.getSubscription()) ? "on" : "off");
    });
  }, []);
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
    ["browser", t("Browser", "ब्राउज़र")],
    ["sms", "SMS"],
    ["email", t("Email", "ईमेल")],
  ];
  const allow = () =>
    action.run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        setPush("refused");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: features.data!.pushKey!,
      });
      const { endpoint, keys } = subscription.toJSON();
      await api("/me/push-subscriptions", { method: "POST", body: { endpoint, keys } });
      setPush("on");
    });
  return (
    <section className={ui.section}>
      <h2>{t("How to tell you", "आपको कैसे बताएँ")}</h2>
      {features.data?.pushKey && push === "off" && (
        <div>
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={action.busy} onClick={allow}>
            {t("Allow notices in this browser", "इस ब्राउज़र में सूचनाएँ आने दें")}
          </button>
        </div>
      )}
      {push === "refused" && (
        <p>
          {t(
            "The browser refused. You can change this in its site settings.",
            "ब्राउज़र ने मना किया। आप इसे उसकी साइट सेटिंग में बदल सकते हैं।",
          )}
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
  const { data, reload } = useLoad<{ items: { purpose: string; given: boolean }[] }>("/me/consents");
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
          <label key={item.purpose} className={ui.tick}>
            <input
              type="checkbox"
              checked={item.given}
              disabled={busy}
              onChange={(event) =>
                run(async () => {
                  await api("/me/consents", {
                    method: "POST",
                    body: { purpose: item.purpose, given: event.target.checked },
                  });
                  reload();
                })
              }
            />
            <span>{names[item.purpose]}</span>
          </label>
        ))}
    </section>
  );
}

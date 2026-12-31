"use client";

import { Waiting } from "@/components/forms";
import { useLoad } from "@/components/use";
import { pick } from "@/lib/pick";
import type { Me } from "@/lib/types";
import type { SectionProps } from "../section";
import { Alerts, Consents } from "./settings/choices";
import { Contacts } from "./settings/contacts";
import { Data, IncidentNotes } from "./settings/data";
import { Identity } from "./settings/identity";
import { Look } from "./settings/look";
import { Nominee } from "./settings/nominee";
import { Passkeys } from "./settings/passkeys";
import { Profile } from "./settings/profile";
import { Sessions } from "./settings/sessions";

export function Settings({ lang }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  if (!me.data) return <Waiting error={me.error} lang={lang} retry={me.reload} />;
  return (
    <>
      <h1>{t("Settings", "सेटिंग")}</h1>
      <IncidentNotes lang={lang} />
      <Profile lang={lang} me={me.data} />
      <Contacts lang={lang} me={me.data} reload={me.reload} />
      <Identity lang={lang} me={me.data} reload={me.reload} />
      <Look lang={lang} />
      <Alerts lang={lang} />
      <Consents lang={lang} />
      <Passkeys lang={lang} />
      <Sessions lang={lang} />
      <Nominee lang={lang} />
      <Data lang={lang} me={me.data} />
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { looksSignedIn } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

/** Pages are the same for everyone, so the browser decides which link to show. */
export function AccountLink({ lang }: { lang: Language }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(looksSignedIn()), []);
  const t = pick(lang);
  return signedIn ? (
    <a href={`/${lang}/account`}>{t("My account", "मेरा खाता")}</a>
  ) : (
    <a href={`/${lang}/sign-in`}>{t("Sign in", "साइन इन")}</a>
  );
}

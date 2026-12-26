"use client";

import { useEffect, useState } from "react";
import { looksSignedIn } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { takePlace } from "@/lib/live";
import type { Language } from "@/lib/site";

// Loaded only for someone signed in, so visitors of public pages do not carry the calls.
const CallWindow = dynamic(() => import("@/app/[lang]/account/sections/call").then((m) => m.CallWindow), {
  ssr: false,
});

/** Rings and runs calls on whatever page holds it. */
export function Ringer({ lang }: { lang: Language }) {
  const [first, setFirst] = useState(false);
  useEffect(() => (looksSignedIn() ? takePlace(setFirst) : undefined), []);
  return first ? <CallWindow lang={lang} /> : null;
}

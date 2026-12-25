"use client";

import { useEffect } from "react";
import { reportFault } from "@/lib/page-fault";

export function FaultWatch() {
  useEffect(() => {
    const failed = (event: ErrorEvent) => reportFault(event.error);
    const rejected = (event: PromiseRejectionEvent) => reportFault(event.reason);
    addEventListener("error", failed);
    addEventListener("unhandledrejection", rejected);
    return () => {
      removeEventListener("error", failed);
      removeEventListener("unhandledrejection", rejected);
    };
  }, []);
  return null;
}

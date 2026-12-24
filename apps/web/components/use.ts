"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import type { Language } from "@/lib/site";

/** Loads something and keeps the last good copy on screen while it loads again. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round asks for a fresh copy
  useEffect(() => {
    if (!path) return;
    const stop = new AbortController();
    api<T>(path, { signal: stop.signal }).then(
      (value) => {
        if (stop.signal.aborted) return;
        setData(value);
        setError(null);
      },
      (problem) => !stop.signal.aborted && setError(problem),
    );
    return () => stop.abort();
  }, [path, round]);
  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { data, error, reload, setData };
}

/** Runs one action at a time and keeps its error for the page to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await work();
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setError(problem);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: () => setError(null) };
}

/** Remembers typed text on this device, so a refresh or crash does not lose it. */
export function useKept<T>(key: string, first: T): [T, (value: T | ((old: T) => T)) => void, () => void] {
  const [value, setValue] = useState(first);
  const ready = useRef(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) setValue(JSON.parse(saved) as T);
    } catch {
      // Private browsing can refuse storage. The form still works.
    }
    ready.current = true;
  }, [key]);
  useEffect(() => {
    if (!ready.current) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value]);
  const forget = useCallback(() => {
    ready.current = false;
    try {
      localStorage.removeItem(key);
    } catch {}
  }, [key]);
  return [value, setValue, forget];
}

export const signInPath = (lang: Language) =>
  `/${lang}/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

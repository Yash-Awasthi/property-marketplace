"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, looksSignedIn } from "@/lib/api";
import { forgetChosen } from "@/lib/compare";
import { changesSoFar, isSure, keepAnswer, keptAnswer } from "@/lib/kept-answers";
import { showWork, signSeen } from "@/lib/press";
import { forgetRecent } from "@/lib/recent";
import { forgetSearches } from "@/lib/recent-searches";
import { forgetNotes } from "@/lib/saved-notes";
import type { Language } from "@/lib/site";
import { useFirstAnswer } from "./answers";

/**
 * Loads something and keeps the last good copy on screen while it loads again. What came with the page, or was heard
 * a moment ago, is there at once.
 */
export function useLoad<T>(path: string | null) {
  const first = useFirstAnswer(path);
  const [data, setData] = useState<T | null>((first.value as T) ?? null);
  const [error, setError] = useState<ApiError | null>(null);
  const [round, setRound] = useState(0);
  const loaded = useRef(0);
  const begun = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round asks for a fresh copy
  useEffect(() => {
    const again = begun.current;
    begun.current = true;
    if (!path) {
      setData(null);
      setError(null);
      return;
    }
    // Asked for again by hand, a copy is not enough.
    if (round === loaded.current) {
      if (first.came && !again) return;
      const kept = keptAnswer(path);
      if (kept !== undefined) {
        setData(kept as T);
        setError(null);
        if (isSure(path)) return;
      }
    }
    loaded.current = round;
    const asked = changesSoFar();
    const stop = new AbortController();
    api<T>(path, { signal: stop.signal }).then(
      async (value) => {
        keepAnswer(path, value, asked);
        await signSeen();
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

/** The words beside the box of the exact place, and the version that a yes is given to. */
export function useConsent() {
  return useLoad<{ publicPlace: { version: string; en: string; hi: string }; pgForWhom?: boolean }>("/features");
}

/** Runs one action at a time and keeps its error for the page to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const from = useRef<Element | null>(null);
  // A button that is off while it works, or a dialog on top of it, loses the focus of the keyboard.
  useEffect(() => {
    if (busy) return;
    if (document.activeElement === document.body) (from.current as HTMLElement | null)?.focus({ preventScroll: true });
    from.current = null;
  }, [busy]);
  const run = useCallback(async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    const signedIn = looksSignedIn();
    from.current = document.activeElement;
    const end = showWork();
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      await end?.((result as unknown) === false ? "none" : "done");
      return result;
    } catch (problem) {
      void end?.("failed");
      if (!(problem instanceof ApiError)) throw problem;
      setError(problem);
      return undefined;
    } finally {
      // Signing out, here or by leaving the account, takes the drafts with it.
      if (signedIn && !looksSignedIn()) forgetDrafts();
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: () => setError(null) };
}

const PREFIX = "kept:";
const DAYS_KEPT = 7;
/** Keys of earlier versions, which had no owner and no end. */
const OLD = /^(list-form|list-step|my-place)$|^(draft|unsent|terms|report|contact):/;

function readKept(store: Storage, name: string): unknown {
  const saved = store.getItem(name);
  if (!saved) return undefined;
  try {
    const { at, value } = JSON.parse(saved);
    if (Date.now() - at < DAYS_KEPT * 86_400_000) return value;
  } catch {}
  store.removeItem(name);
  return undefined;
}

let owner: Promise<string | null | undefined> | undefined;

/** The account drafts belong to: null when signed out, undefined when it cannot be told. */
function draftOwner() {
  if (!looksSignedIn()) return Promise.resolve(null);
  owner ??= api<{ id: string }>("/me").then(
    (me) => me.id,
    (problem) => {
      owner = undefined;
      if (problem instanceof ApiError && problem.code === "SIGN_IN") forgetDrafts();
      return undefined;
    },
  );
  return owner;
}

/** Removes everything typed and kept in this browser. */
export function forgetDrafts() {
  owner = undefined;
  forgetRecent();
  forgetSearches();
  forgetNotes();
  forgetChosen();
  try {
    for (const store of [localStorage, sessionStorage]) {
      for (const name of Object.keys(store)) if (name.startsWith(PREFIX)) store.removeItem(name);
    }
  } catch {}
}

/** Drops what has run out, and the drafts of accounts once nobody is signed in. */
function sweep() {
  if (!looksSignedIn()) forgetNotes();
  try {
    for (const name of Object.keys(localStorage)) {
      if (OLD.test(name) || (name.startsWith(PREFIX) && !looksSignedIn())) localStorage.removeItem(name);
      else if (name.startsWith(PREFIX)) readKept(localStorage, name);
    }
  } catch {
    // Private browsing can refuse storage. The forms still work.
  }
}
if (typeof window !== "undefined") sweep();

type Change<T> = (old: T) => T;
interface Slot<T> {
  key: string;
  /** Changes made before the saved copy was read. They are made again on top of it. */
  early: Change<T>[] | null;
  to?: { store: Storage; name: string; account: boolean };
  closed?: boolean;
}

/**
 * Remembers typed text for seven days, so a refresh or crash does not lose it. Each account has
 * its own copy; what is typed while signed out stays in the tab. `keep` leaves out what must not
 * be stored.
 */
export function useKept<T>(
  key: string,
  first: T,
  keep?: (value: T) => unknown,
): [T, (value: T | Change<T>) => void, () => void] {
  const [state, setState] = useState({ key, value: first, save: false });
  const latest = useRef({ first, keep });
  latest.current = { first, keep };
  const slot = useRef<Slot<T>>({ key, early: [] });
  if (slot.current.key !== key) slot.current = { key, early: [] };

  const write = useCallback((to: NonNullable<Slot<T>["to"]>, value: T) => {
    if (to.account && !looksSignedIn()) return;
    const kept = latest.current.keep ? latest.current.keep(value) : value;
    try {
      to.store.setItem(to.name, JSON.stringify({ at: Date.now(), value: kept }));
    } catch {}
  }, []);

  useEffect(() => {
    const mine = slot.current;
    let gone = false;
    void draftOwner().then((id) => {
      if (gone || id === undefined || mine.closed) return;
      let found: unknown;
      try {
        const store = id ? localStorage : sessionStorage;
        mine.to = { store, name: `${PREFIX}${id ?? ""}:${key}`, account: Boolean(id) };
        found = readKept(store, mine.to.name);
        // Typed just before signing in, in this tab.
        const before = id ? readKept(sessionStorage, `${PREFIX}:${key}`) : undefined;
        if (before !== undefined) {
          sessionStorage.removeItem(`${PREFIX}:${key}`);
          found = before;
          write(mine.to, before as T);
        }
      } catch {
        return;
      }
      const early = mine.early ?? [];
      mine.early = null;
      setState((old) => ({
        key,
        value:
          found === undefined
            ? old.key === key
              ? old.value
              : latest.current.first
            : early.reduce((value, change) => change(value), found as T),
        save: early.length > 0,
      }));
    });
    return () => {
      gone = true;
    };
  }, [key, write]);

  useEffect(() => {
    const { to } = slot.current;
    if (to && state.save && state.key === slot.current.key) write(to, state.value);
  }, [state, write]);

  const set = useCallback(
    (next: T | Change<T>) => {
      const change = typeof next === "function" ? (next as Change<T>) : () => next;
      slot.current.early?.push(change);
      setState((old) => ({ key, value: change(old.key === key ? old.value : latest.current.first), save: true }));
    },
    [key],
  );
  const forget = useCallback(() => {
    const mine = slot.current;
    mine.closed = true;
    try {
      mine.to?.store.removeItem(mine.to.name);
    } catch {}
    mine.to = undefined;
  }, []);
  return [state.key === key ? state.value : first, set, forget];
}

/** What to go on with after signing in. Only a press before it counts, and only in this tab. */
const MEANT = "meant";
export function mean(what: string) {
  try {
    sessionStorage.setItem(MEANT, JSON.stringify({ what, at: Date.now() }));
  } catch {}
}
export function wasMeant(what: string) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(MEANT) ?? "null") as { what: string; at: number } | null;
    if (kept?.what !== what) return false;
    sessionStorage.removeItem(MEANT);
    return Date.now() - kept.at < 15 * 60_000;
  } catch {
    return false;
  }
}

export const signInPath = (lang: Language) =>
  `/${lang}/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

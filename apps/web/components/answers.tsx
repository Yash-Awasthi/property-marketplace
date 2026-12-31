"use client";

import { createContext, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { keepAnswer, keptAnswer } from "@/lib/kept-answers";

export interface Given {
  /** What the server asked the API while it made the page, by path. */
  answers: Record<string, unknown>;
  /** Only while the server finds out what a page needs (lib/answers-for.ts). */
  missing?: Set<string>;
}
export const Answers = createContext<Given | null>(null);

const never = () => () => {};
/**
 * True on the server, and in the browser while React takes over what the server drew. A part can be taken over long
 * after the page came, and must then begin with the same words.
 */
export const useTakingOver = () =>
  useSyncExternalStore(
    never,
    () => false,
    () => true,
  );

/** What a part of the page begins with, and whether it came with the page. A part that opens later asks the memory. */
export function useFirstAnswer(path: string | null): { value: unknown; came: boolean } {
  const given = useContext(Answers);
  const takingOver = useTakingOver();
  return useState(() => {
    if (!path) return { value: undefined, came: false };
    if (!takingOver) return { value: keptAnswer(path), came: false };
    if (given && path in given.answers) return { value: given.answers[path], came: true };
    given?.missing?.add(path);
    return { value: undefined, came: false };
  })[0];
}

/** Around an island whose page brings answers. They travel as text, which is shorter than what Astro makes of them. */
export function WithAnswers({ answers, children }: { answers?: string; children: ReactNode }) {
  const [given] = useState<Given>(() => ({ answers: answers ? JSON.parse(answers) : {} }));
  useEffect(() => {
    for (const [path, value] of Object.entries(given.answers)) keepAnswer(path, value);
  }, [given]);
  return <Answers value={given}>{children}</Answers>;
}

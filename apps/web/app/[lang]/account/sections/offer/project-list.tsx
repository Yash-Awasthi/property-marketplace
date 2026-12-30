"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { ask } from "@/lib/ask";
import { parseMoney } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export interface Input {
  key: string;
  label: string;
  type?: "number" | "date" | "money" | "long" | "select" | "photos";
  required?: boolean;
  help?: string;
  options?: { value: string; label: string; picture?: string }[];
}

type Values = Record<string, string | string[]>;
export interface Item {
  id: string;
  title: string;
  about: string;
  values: Values;
}

const empty = (inputs: Input[]): Values =>
  Object.fromEntries(inputs.map(({ key, type }) => [key, type === "photos" ? [] : ""]));

/** One list of the project, with a form to add an entry or change one. */
export function ProjectList({
  lang,
  title,
  add,
  path,
  inputs,
  items,
  full,
  headers,
  onSaved,
}: {
  lang: Language;
  title: string;
  add: string;
  path: string;
  inputs: Input[];
  items: Item[];
  full: boolean;
  headers: () => Record<string, string>;
  onSaved: (reply: unknown) => void;
}) {
  const t = pick(lang);
  /** The id of the entry in the form, "" for a new one. */
  const [open, setOpen] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [unread, setUnread] = useState<string | null>(null);
  const { busy, error, run, clear } = useAction();

  const show = (id: string | null, next: Values = {}) => {
    clear();
    setUnread(null);
    setValues(next);
    setOpen(id);
  };
  const send = (method: "POST" | "PUT" | "DELETE", id: string, body?: object) =>
    run(async () => {
      onSaved(await api(`${path}${id && `/${id}`}`, { method, body, headers: headers() }));
      show(null);
    });
  const save = (event: FormEvent) => {
    event.preventDefault();
    const body: Record<string, unknown> = {};
    for (const { key, type } of inputs) {
      const value = values[key]!;
      if (typeof value !== "string" || type === "photos") body[key] = value;
      else if (!value.trim()) body[key] = null;
      else if (type === "money") {
        body[key] = parseMoney(value);
        if (body[key] === null) return setUnread(key);
      } else body[key] = type === "number" ? Number(value) : value;
    }
    setUnread(null);
    void send(open ? "PUT" : "POST", open!, body);
  };

  const form = (
    <form className={ui.stack} onSubmit={save}>
      {inputs.map(({ key, label, type, required, help, options }) => {
        const value = values[key] ?? "";
        const set = (next: string | string[]) => setValues((old) => ({ ...old, [key]: next }));
        const fault = unread === key ? t("Write an amount, such as 45 lakh", "रकम लिखें, जैसे 45 लाख") : error?.fields[key];
        if (type === "photos") {
          const chosen = value as string[];
          return (
            <fieldset key={key} className={ui.group}>
              <legend>{label}</legend>
              {!options?.length && <p className={ui.help}>{help}</p>}
              <div className={ui.row}>
                {options?.map((option, at) => (
                  <label key={option.value} className={ui.tick}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(option.value)}
                      onChange={(event) =>
                        set(
                          event.target.checked ? [...chosen, option.value] : chosen.filter((id) => id !== option.value),
                        )
                      }
                    />
                    {option.picture && <img src={option.picture} width={96} height={72} alt="" />}
                    <span>{t(`Photo ${at + 1}`, `फ़ोटो ${at + 1}`)}</span>
                  </label>
                ))}
              </div>
              {fault && <p className={ui.fault}>{fault}</p>}
            </fieldset>
          );
        }
        return (
          <Field key={key} label={label} help={help} fault={fault}>
            {(field) => {
              const shared = {
                ...field,
                required,
                value: value as string,
                onChange: (event: { target: { value: string } }) => set(event.target.value),
              };
              if (type === "long") return <textarea {...shared} maxLength={1000} />;
              if (type === "select") {
                return (
                  <select {...shared}>
                    <option value="">{t("Not given", "नहीं बताया")}</option>
                    {options?.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                );
              }
              return (
                <input
                  {...shared}
                  className={ui.input}
                  type={type === "money" ? "text" : (type ?? "text")}
                  step={type === "number" ? "any" : undefined}
                  min={type === "number" ? 0 : undefined}
                />
              );
            }}
          </Field>
        );
      })}
      <Problem error={error} lang={lang} />
      <div className={ui.row}>
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save", "सहेजें")}
        </button>
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => show(null)}>
          {t("Cancel", "रद्द करें")}
        </button>
      </div>
    </form>
  );

  return (
    <section className={ui.stack} aria-label={title}>
      <h3>{title}</h3>
      {open === null && <Problem error={error} lang={lang} />}
      {items.length > 0 && (
        <ul className={ui.items}>
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <span>{item.about}</span>
              {open === item.id ? (
                form
              ) : (
                <div className={ui.row}>
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    aria-label={t(`Change ${item.title}`, `${item.title} बदलें`)}
                    onClick={() => show(item.id, item.values)}
                  >
                    {t("Change", "बदलें")}
                  </button>
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    aria-label={t(`Remove ${item.title}`, `${item.title} हटाएँ`)}
                    disabled={busy}
                    onClick={async () => {
                      if (await ask(t(`Remove ${item.title}?`, `${item.title} हटाएँ?`), t("Yes, remove", "हाँ, हटाएँ")))
                        void send("DELETE", item.id);
                    }}
                  >
                    {t("Remove", "हटाएँ")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open === "" && form}
      {open !== "" && !full && (
        <div className={ui.row}>
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => show("", empty(inputs))}>
            {add}
          </button>
        </div>
      )}
    </section>
  );
}

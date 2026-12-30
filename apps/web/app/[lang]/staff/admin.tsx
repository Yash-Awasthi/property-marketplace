"use client";

import { type FormEvent, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { actionName, subjectName } from "@/lib/staff-text";
import { Decide } from "./decide";
import { type Draft, missing, RuleFields, type RuleSet, ruleLines, toDraft, toVersion } from "./rule-fields";
import styles from "./staff.module.css";

interface Version extends RuleSet {
  id: string;
  version: number;
}
interface Proposal extends RuleSet {
  id: string;
  requestedBy: string;
  reason: string;
}
interface StateRulesData {
  items: Version[];
  proposals: Proposal[];
  /** How many people asked to be told when a state opens. */
  waiting: Record<string, number>;
}

export function StateRules({ lang, myId }: { lang: Language; myId: string }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<StateRulesData>("/staff/state-rules");
  const [draft, setDraft] = useState<Draft>(() => toDraft());
  /** The newest version when the draft was started. The server refuses the draft if there is a newer one. */
  const [base, setBase] = useState({ state: "", version: 0 });
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState("");
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const { busy, error: fault, run } = useAction();
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const set = (next: Partial<Draft>) => {
    setSaved("");
    setDraft((old) => ({ ...old, ...next }));
  };
  const code = draft.stateCode.trim().toUpperCase();
  // Newest first within a state.
  const latest = (state: string) => data.items.find((item) => item.stateCode === state);
  const startFor = (state: string) => setBase({ state, version: latest(state)?.version ?? 0 });
  const named = (item: Version) => `${item.stateCode} ${item.version}`;
  const versions = [left, right].map((id) => data.items.find((item) => item.id === id));
  const save = (event: FormEvent) => {
    event.preventDefault();
    setSaved("");
    return run(async () => {
      const answer = await api<{ proposalId?: string; version?: number }>("/staff/state-rules", {
        method: "POST",
        body: { ...toVersion(draft), reason: reason.trim(), baseVersion: base.version },
      });
      setSaved(
        answer.proposalId
          ? t("Sent. Another administrator must approve it.", "भेज दिया। दूसरे प्रशासक की मंज़ूरी चाहिए।")
          : t("Saved.", "सहेजा गया।"),
      );
      if (answer.version) setBase({ state: code, version: answer.version });
      setReason("");
      reload();
    });
  };
  const empty = draft.open ? missing(draft, lang) : [];
  const choose = (label: string, value: string, change: (id: string) => void) => (
    <Field label={label}>
      {(props) => (
        <select {...props} value={value} onChange={(event) => change(event.target.value)}>
          <option value="">{t("Choose", "चुनें")}</option>
          {data.items.map((item) => (
            <option key={item.id} value={item.id}>
              {named(item)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  return (
    <>
      {data.proposals.length > 0 && (
        <section className={ui.stack}>
          <h2>{t("Waiting for approval", "मंज़ूरी का इंतज़ार")}</h2>
          <ul className={ui.items}>
            {data.proposals.map((proposal) => {
              const own = proposal.requestedBy === myId;
              const now = latest(proposal.stateCode);
              return (
                <li key={proposal.id}>
                  <h3>
                    {proposal.stateCode}:{" "}
                    {proposal.openToPublic
                      ? t("open to the public", "सबके लिए खुला")
                      : t("close to the public", "सबके लिए बंद")}
                  </h3>
                  <p>{proposal.reason}</p>
                  <details>
                    <summary>{t("What would change", "क्या बदलेगा")}</summary>
                    <Compare
                      lang={lang}
                      sides={[
                        ...(now ? [{ name: named(now), set: now }] : []),
                        { name: t("Proposed", "प्रस्तावित"), set: proposal },
                      ]}
                    />
                  </details>
                  {own && (
                    <p>
                      {t(
                        "You asked for this, so another administrator must approve it.",
                        "यह आपने माँगा है, इसलिए कोई और प्रशासक मंज़ूरी देगा।",
                      )}
                    </p>
                  )}
                  <Decide
                    lang={lang}
                    path={`/staff/state-rules/proposals/${proposal.id}`}
                    done={reload}
                    choices={[
                      ...(own ? [] : [{ label: t("Approve", "मंज़ूर करें"), body: { decision: "approved" } }]),
                      {
                        label: own ? t("Take it back", "वापस लें") : t("Refuse", "मना करें"),
                        body: { decision: "refused" },
                        danger: true,
                      },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <ul className={ui.items}>
        {data.items.map((item) => (
          <li key={item.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <strong>
                {item.stateCode}, {t("version", "रूप")} {item.version}
              </strong>
              <Badge tone={item.openToPublic ? "good" : "wait"}>
                {item.openToPublic ? t("Open", "खुला") : t("Closed", "बंद")}
              </Badge>
            </div>
            <p>
              {t("From", "से")} {day(item.effectiveFrom, lang)}. {t("Reviewed by", "जाँचा")}:{" "}
              {item.reviewedBy ? <Typed text={item.reviewedBy} /> : t("nobody yet", "अभी किसी ने नहीं")}
            </p>
            {data.waiting[item.stateCode] && !latest(item.stateCode)?.openToPublic ? (
              <p>
                {t(
                  `${data.waiting[item.stateCode]} people asked to be told when it opens.`,
                  `${data.waiting[item.stateCode]} लोगों ने खुलने पर बताने को कहा है।`,
                )}
              </p>
            ) : null}
            <details>
              <summary>{t("Rules and sources", "नियम और स्रोत")}</summary>
              <Compare lang={lang} sides={[{ name: named(item), set: item }]} />
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                onClick={() => {
                  set({ ...toDraft(item), reviewedBy: "", effectiveFrom: "" });
                  startFor(item.stateCode);
                }}
              >
                {t("Start a new version from this", "इससे नया रूप बनाएँ")}
              </button>
            </details>
          </li>
        ))}
      </ul>
      {data.items.length > 1 && (
        <section className={ui.stack}>
          <h2>{t("Compare two versions", "दो रूपों की तुलना")}</h2>
          <div className={ui.two}>
            {choose(t("First version", "पहला रूप"), left, setLeft)}
            {choose(t("Second version", "दूसरा रूप"), right, setRight)}
          </div>
          {versions[0] && versions[1] && left !== right && (
            <Compare lang={lang} sides={versions.map((item) => ({ name: named(item!), set: item! }))} />
          )}
        </section>
      )}
      <h2>{t("New version", "नया रूप")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <Field label={t("State code", "राज्य कोड")} help={t("Two letters, such as CG", "दो अक्षर, जैसे CG")}>
          {(props) => (
            <input
              {...props}
              className={ui.input}
              required
              pattern="[A-Za-z]{2}"
              value={draft.stateCode}
              onChange={(event) => {
                set({ stateCode: event.target.value });
                const next = event.target.value.trim().toUpperCase();
                if (next !== base.state) startFor(next);
              }}
            />
          )}
        </Field>
        {data.proposals.some((proposal) => proposal.stateCode === code) && (
          <p className={ui.note}>
            {t(
              "A change for this state waits for approval. Decide it first.",
              "इस राज्य का एक बदलाव मंज़ूरी के इंतज़ार में है। पहले उस पर फ़ैसला करें।",
            )}
          </p>
        )}
        <RuleFields lang={lang} draft={draft} set={set} />
        {draft.open && (
          <div className={ui.note}>
            <p>
              <strong>{t("Before this state opens", "इस राज्य के खुलने से पहले")}</strong>
            </p>
            <p>
              {t(
                "Its cities and localities must be imported under Places. The server refuses otherwise.",
                "इसके शहर और इलाके “जगहें” में आयात होने चाहिए। वरना सर्वर मना करेगा।",
              )}
            </p>
            {empty.length > 0 && (
              <>
                <p>{t("Still empty:", "अभी खाली है:")}</p>
                <ul>
                  {empty.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <Field label={t("Reason for this version", "इस रूप का कारण")}>
          {(props) => (
            <input
              {...props}
              className={ui.input}
              required
              minLength={5}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the new version", "नया रूप सहेजें")}
        </button>
        <p role="status">{saved}</p>
      </form>
    </>
  );
}

/** Rules are written in both languages side by side. A screen reader is told which part is English. */
function Typed({ text }: { text: string }) {
  return text.split(/(\n|, |: )/).map((part, at) =>
    /[a-z]/i.test(part) && !/[\u0900-\u097f]/.test(part) ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move
      <span key={at} lang="en">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** The rules as named lines, in one column for each version. */
function Compare({ lang, sides }: { lang: Language; sides: { name: string; set: RuleSet }[] }) {
  const t = pick(lang);
  const columns = sides.map((side) => ruleLines(side.set, lang));
  return (
    <div className={ui.fit}>
      <table className={ui.table} data-stack>
        <thead>
          <tr>
            <th scope="col">{t("Rule", "नियम")}</th>
            {sides.map((side) => (
              <th key={side.name} scope="col">
                {side.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {columns[0]!.map(([name, value], index) => (
            <tr key={name}>
              <th scope="row">
                {name}
                {columns.some((column) => column[index]![1] !== value) && (
                  <>
                    {" "}
                    <Badge tone="wait">{t("Differs", "अलग है")}</Badge>
                  </>
                )}
              </th>
              {columns.map((column, at) => (
                <td key={sides[at]!.name} data-label={sides[at]!.name} style={{ whiteSpace: "pre-line" }}>
                  <Typed text={column[index]![1]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Entry {
  id: number;
  action: string;
  subjectType: string;
  subjectId: string | null;
  reason: string | null;
  recordedAt: string;
  actor: string | null;
}

export function Audit({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [form, setForm] = useState({ action: "", subject: "", from: "", to: "" });
  const [query, setQuery] = useState("");
  const { data, error, reload } = useLoad<{ items: Entry[] }>(`/staff/audit?${query}`);
  const field = (key: keyof typeof form, label: string, type = "text") => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={type}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(new URLSearchParams(Object.entries(form).filter(([, value]) => value.trim())).toString());
        }}
      >
        <div className={ui.two}>
          {field("action", t("Action starts with", "काम का नाम"))}
          {field("subject", t("Item id", "वस्तु की आईडी"))}
          {field("from", t("From", "से"), "date")}
          {field("to", t("To", "तक"), "date")}
        </div>
        <button type="submit" className={`${ui.button} ${ui.quiet}`}>
          {t("Search", "खोजें")}
        </button>
      </form>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <div className={ui.fit}>
          <table className={ui.table} data-stack>
            <thead>
              <tr>
                <th scope="col">{t("Time", "समय")}</th>
                <th scope="col">{t("Person", "व्यक्ति")}</th>
                <th scope="col">{t("Action", "काम")}</th>
                <th scope="col">{t("Reason", "कारण")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((entry) => (
                <tr key={entry.id}>
                  <td data-label={t("Time", "समय")}>{dayTime(entry.recordedAt, lang)}</td>
                  <td data-label={t("Person", "व्यक्ति")}>{entry.actor ?? t("Program", "प्रोग्राम")}</td>
                  <td>
                    {actionName(lang, entry.action)}
                    <br />
                    <small>
                      {subjectName(lang, entry.subjectType)} {entry.subjectId}
                    </small>
                  </td>
                  <td data-label={t("Reason", "कारण")}>{entry.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.items.length === 50 && (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          onClick={() => {
            const next = new URLSearchParams(query);
            next.set("before", String(data.items.at(-1)!.id));
            setQuery(next.toString());
          }}
        >
          {t("Older", "पुराने")}
        </button>
      )}
    </>
  );
}

export function Switches({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{
    advertising: boolean;
    payments: boolean;
    advertPlaces: { sides: boolean; banner: boolean; popup: boolean };
  }>("/features");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const { sides, banner, popup } = data.advertPlaces;
  const rows: [string, string, string, boolean][] = [
    [
      "advertising",
      t("Advertising", "विज्ञापन"),
      t(
        "Businesses can register and send adverts. Nothing shows until a place below is on too.",
        "व्यवसाय जुड़ सकते हैं और विज्ञापन भेज सकते हैं। जब तक नीचे कोई जगह चालू न हो, कुछ नहीं दिखता।",
      ),
      data.advertising,
    ],
    ...(data.advertising
      ? ([
          [
            "advert_sides",
            t("Beside the page", "पेज के दोनों ओर"),
            t("Tall boxes left and right, on wide screens only.", "बाएँ और दाएँ ऊँचे बॉक्स, केवल चौड़ी स्क्रीन पर।"),
            sides,
          ],
          [
            "advert_banner",
            t("In the page", "पेज के भीतर"),
            t("One wide box in or under the content.", "सामग्री के बीच या नीचे एक चौड़ा बॉक्स।"),
            banner,
          ],
          [
            "advert_popup",
            t("Window on the first page", "पहले पेज पर विंडो"),
            t("Opens when somebody arrives or loads the page again.", "जब कोई साइट पर आए या पेज फिर लोड करे, तब खुलती है।"),
            popup,
          ],
        ] as [string, string, string, boolean][])
      : []),
  ];
  return (
    <ul className={styles.switches}>
      {rows.map(([name, label, what, on]) => (
        <li key={name} data-on={on ? "" : undefined}>
          <div>
            <strong>{label}</strong>{" "}
            <Badge tone={on ? "good" : undefined}>{on ? t("On", "चालू") : t("Off", "बंद")}</Badge>
            <p className={ui.help}>
              {what}
              {name === "advertising" && !data.payments && (
                <>
                  {" "}
                  {t(
                    "No payment company is connected, so agree on the payment yourself before you run an advert.",
                    "कोई भुगतान कंपनी नहीं जुड़ी है, इसलिए विज्ञापन चलाने से पहले भुगतान खुद तय करें।",
                  )}
                </>
              )}
            </p>
          </div>
          {/* It closes again once it was turned. */}
          <details key={String(on)}>
            <summary>{t("Change", "बदलें")}</summary>
            <Decide
              lang={lang}
              path={`/staff/features/${name}`}
              method="PUT"
              done={reload}
              choices={[
                {
                  label: on ? t("Switch off", "बंद करें") : t("Switch on", "चालू करें"),
                  body: { enabled: !on },
                  danger: !on,
                },
              ]}
            />
          </details>
        </li>
      ))}
    </ul>
  );
}

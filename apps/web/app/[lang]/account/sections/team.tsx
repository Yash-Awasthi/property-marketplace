"use client";

import { type FormEvent, useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import type { SectionProps } from "../section";

type Role = "owner" | "manager" | "member";
type Kind = "broker" | "builder" | "company";
interface Rights {
  mayList: boolean;
  mayChat: boolean;
  mayNumbers: boolean;
}
interface Member extends Rights {
  id: string;
  name: string;
  role: Role;
  joinedAt: string;
  offers?: number;
  checked: boolean;
}
interface OfficeData {
  office: { id: string; name: string; kind: Kind; nameIsPublic: boolean };
  me: Rights & { id: string; role: Role };
  members: Member[];
  invites: { id: string; role: Role; createdAt: string; endsAt: string; invitedBy: string }[];
  registrations: {
    id: string;
    kind: string;
    reference: string | null;
    result: string;
    note: string | null;
    expiresAt: string | null;
  }[];
}
type Loaded = OfficeData | { office: null };
interface Invite extends Rights {
  id: string;
  office: string;
  role: Role;
  invitedBy: string;
  endsAt: string;
}

const roleName = (lang: Language, role: Role) => {
  const t = pick(lang);
  return { owner: t("Owner", "मालिक"), manager: t("Manager", "प्रबंधक"), member: t("Member", "सदस्य") }[role];
};
const kindName = (lang: Language, kind: Kind) => {
  const t = pick(lang);
  return { broker: t("Broker", "ब्रोकर"), builder: t("Builder", "बिल्डर"), company: t("Company", "कंपनी") }[kind];
};
const RIGHTS = ["mayList", "mayChat", "mayNumbers"] as const;
const rightName = (lang: Language, right: (typeof RIGHTS)[number]) => {
  const t = pick(lang);
  return {
    mayList: t("Listings of the office", "दफ़्तर के प्रस्ताव"),
    mayChat: t("Chats of the office", "दफ़्तर की बातचीत"),
    mayNumbers: t("Results of the office", "दफ़्तर के नतीजे"),
  }[right];
};
const resultName = (lang: Language, result: string) => {
  const t = pick(lang);
  if (result === "passed") return t("Passed", "सही");
  if (result === "pending") return t("Being checked", "जाँच चल रही है");
  return result === "expired" ? t("Ended", "समाप्त") : t("Not passed", "सही नहीं");
};

export function Team({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Loaded>("/office");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      <h1>{t("Office and team", "दफ़्तर और टीम")}</h1>
      {data.office === null ? (
        <>
          <Invites lang={lang} joined={reload} />
          <Open lang={lang} opened={reload} />
        </>
      ) : (
        <Office lang={lang} data={data as OfficeData} reload={reload} />
      )}
    </>
  );
}

function Invites({ lang, joined }: { lang: Language; joined: () => void }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: Invite[] }>("/me/office-invites");
  const { busy, error, run } = useAction();
  if (!data?.items.length) return null;
  const answer = (id: string, word: "yes" | "no") =>
    run(async () => {
      await api(`/me/office-invites/${id}`, { method: "POST", body: { answer: word } });
      if (word === "yes") joined();
      else reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Invitations", "निमंत्रण")}</h2>
      <Problem error={error} lang={lang} />
      <ul className={ui.items}>
        {data.items.map((invite) => (
          <li key={invite.id}>
            <strong>{invite.office}</strong>
            <p>
              {t(`${invite.invitedBy} invites you as: `, `${invite.invitedBy} आपको इस रूप में बुला रहे हैं: `)}
              {roleName(lang, invite.role)}
            </p>
            <p className={ui.help}>
              {t(
                "Listings you make as a broker or builder, and their chats, then belong to the office and stay there when you leave.",
                "इसके बाद ब्रोकर या बिल्डर के रूप में डाले गए आपके प्रस्ताव और उनकी बातचीत दफ़्तर की होगी और आपके जाने पर वहीं रहेगी।",
              )}{" "}
              {t(`Answer by ${day(invite.endsAt, lang)}.`, `${day(invite.endsAt, lang)} तक जवाब दें।`)}
            </p>
            <div className={ui.row}>
              <button type="button" className={ui.button} disabled={busy} onClick={() => answer(invite.id, "yes")}>
                {t("Join", "जुड़ें")}
              </button>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => answer(invite.id, "no")}
              >
                {t("Refuse", "मना करें")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Open({ lang, opened }: { lang: Language; opened: () => void }) {
  const t = pick(lang);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("broker");
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/office", { method: "POST", body: { name: name.trim(), kind } });
      opened();
    });
  };
  return (
    <section className={ui.section}>
      <h2>{t("Open an office", "दफ़्तर खोलें")}</h2>
      <p className={ui.lead}>
        {t(
          "Work with colleagues on the same listings and chats. You need an identity check first.",
          "सहकर्मियों के साथ उन्हीं प्रस्तावों और बातचीत पर काम करें। पहले आपकी पहचान की जाँच ज़रूरी है।",
        )}
      </p>
      <form className={ui.stack} onSubmit={submit}>
        <Problem error={error} lang={lang} />
        <Field label={t("Name of the office", "दफ़्तर का नाम")} fault={error?.fields?.name}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              minLength={2}
              maxLength={120}
              autoComplete="organization"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label={t("Kind", "प्रकार")}>
          {(field) => (
            <select
              {...field}
              className={ui.input}
              value={kind}
              onChange={(event) => setKind(event.target.value as Kind)}
            >
              {(["broker", "builder", "company"] as const).map((key) => (
                <option key={key} value={key}>
                  {kindName(lang, key)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <button type="submit" className={ui.button} disabled={busy}>
            {t("Open the office", "दफ़्तर खोलें")}
          </button>
        </div>
      </form>
    </section>
  );
}

function Office({ lang, data, reload }: { lang: Language; data: OfficeData; reload: () => void }) {
  const t = pick(lang);
  const { office, me, members } = data;
  const leader = me.role !== "member";
  const features = useLoad<{ bulkImport: boolean }>("/features");
  return (
    <>
      {features.data?.bulkImport && me.mayList && (
        <p>
          <a href={`/${lang}/account/import`}>{t("Many listings at once", "एक साथ कई प्रस्ताव")}</a>
        </p>
      )}
      <p className={ui.lead}>
        <strong>{office.name}</strong>, {kindName(lang, office.kind)}
      </p>
      <p className={ui.help}>
        {office.nameIsPublic
          ? t("Buyers see this name beside your listings.", "खरीदार आपके प्रस्तावों के साथ यह नाम देखते हैं।")
          : t(
              "Buyers see this name once a registration of the office has passed its check.",
              "दफ़्तर का कोई पंजीकरण जाँच में सही होने के बाद खरीदार यह नाम देखेंगे।",
            )}
      </p>
      <section className={ui.section} aria-label={t("People", "लोग")}>
        <h2>{t("People", "लोग")}</h2>
        <ul className={ui.items}>
          {members.map((member) => (
            <MemberRow key={member.id} lang={lang} member={member} me={me} all={members} reload={reload} />
          ))}
        </ul>
      </section>
      {leader && <InviteForm lang={lang} data={data} reload={reload} />}
      <Registrations lang={lang} data={data} leader={leader} reload={reload} />
    </>
  );
}

function MemberRow({
  lang,
  member,
  me,
  all,
  reload,
}: {
  lang: Language;
  member: Member;
  me: OfficeData["me"];
  all: Member[];
  reload: () => void;
}) {
  const t = pick(lang);
  const [leaving, setLeaving] = useState(false);
  const [to, setTo] = useState("");
  const { busy, error, run } = useAction();
  const mine = member.id === me.id;
  const mayChange = me.role === "owner" || (me.role === "manager" && member.role === "member");
  const save = (body: Partial<Rights> & { role?: Role }) =>
    run(async () => {
      await api(`/office/members/${member.id}`, { method: "PATCH", body });
      reload();
    });
  const others = all.filter((row) => row.id !== member.id && (row.role !== "member" || (row.mayList && row.mayChat)));
  const end = () =>
    run(async () => {
      await api(`/office/members/${member.id}${to ? `?to=${to}` : ""}`, { method: "DELETE" });
      reload();
    });
  return (
    <li>
      <div className={`${ui.row} ${ui.between}`}>
        <strong>
          {member.name}
          {mine && t(" (you)", " (आप)")}
        </strong>
        <Badge>{roleName(lang, member.role)}</Badge>
      </div>
      <p className={ui.help}>
        {t(`Since ${day(member.joinedAt, lang)}`, `${day(member.joinedAt, lang)} से`)}
        {member.offers !== undefined && t(`, ${member.offers} open listings`, `, ${member.offers} खुले प्रस्ताव`)}
        {!member.checked && t(", identity not checked yet", ", पहचान की जाँच बाकी")}
      </p>
      <Problem error={error} lang={lang} />
      {mayChange && me.role === "owner" && (
        <Field label={t(`Role of ${member.name}`, `${member.name} की भूमिका`)}>
          {(field) => (
            <select
              {...field}
              className={ui.input}
              value={member.role}
              disabled={busy}
              onChange={(event) => save({ role: event.target.value as Role })}
            >
              {(["owner", "manager", "member"] as const).map((role) => (
                <option key={role} value={role}>
                  {roleName(lang, role)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {member.role === "member" && (
        <fieldset className={ui.stack} disabled={!mayChange || busy}>
          <legend>{t("May work with", "इन पर काम कर सकते हैं")}</legend>
          {RIGHTS.map((right) => (
            <label key={right} className={ui.tick}>
              <input
                type="checkbox"
                checked={member[right]}
                onChange={(event) => save({ [right]: event.target.checked })}
              />
              <span>{rightName(lang, right)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {(mine || mayChange) && !leaving && (
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setLeaving(true)}>
          {mine ? t("Leave the office", "दफ़्तर छोड़ें") : t("Remove from the office", "दफ़्तर से हटाएँ")}
        </button>
      )}
      {leaving && (
        <div className={ui.stack}>
          <p>
            {all.length === 1
              ? t(
                  "You are the last person here, so the office closes. Your listings stay yours, but need your own registration.",
                  "आप यहाँ आखिरी व्यक्ति हैं, इसलिए दफ़्तर बंद हो जाएगा। आपके प्रस्ताव आपके रहेंगे, पर आपका अपना पंजीकरण चाहिए।",
                )
              : t(
                  "All listings and chats of the office go to a colleague. After that nothing of the office opens here.",
                  "दफ़्तर के सभी प्रस्ताव और बातचीत किसी सहकर्मी को मिलेंगे। उसके बाद यहाँ दफ़्तर का कुछ नहीं खुलेगा।",
                )}
          </p>
          {all.length > 1 && (
            <Field label={t("Who takes over", "कौन संभालेगा")} fault={error?.fields?.to}>
              {(field) => (
                <select {...field} className={ui.input} value={to} onChange={(event) => setTo(event.target.value)}>
                  <option value="">{t("The owner", "मालिक")}</option>
                  {others.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <div className={ui.row}>
            <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={end}>
              {t("Yes, end it", "हाँ, खत्म करें")}
            </button>
            <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setLeaving(false)}>
              {t("Keep it", "रहने दें")}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function InviteForm({ lang, data, reload }: { lang: Language; data: OfficeData; reload: () => void }) {
  const t = pick(lang);
  const [contact, setContact] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSent(false);
    void run(async () => {
      await api("/office/invites", { method: "POST", body: { contact, role } });
      setContact("");
      setSent(true);
      reload();
    });
  };
  const withdraw = (id: string) =>
    run(async () => {
      await api(`/office/invites/${id}`, { method: "DELETE" });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Invite a colleague", "सहकर्मी को बुलाएँ")}</h2>
      <form className={ui.stack} onSubmit={submit}>
        <Problem error={error} lang={lang} />
        <Field label={t("Mobile number or email", "मोबाइल नंबर या ईमेल")} fault={error?.fields?.contact}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              maxLength={120}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={contact}
              onChange={(event) => setContact(event.target.value)}
            />
          )}
        </Field>
        {data.me.role === "owner" && (
          <Field label={t("Role", "भूमिका")}>
            {(field) => (
              <select
                {...field}
                className={ui.input}
                value={role}
                onChange={(event) => setRole(event.target.value as Role)}
              >
                <option value="member">{roleName(lang, "member")}</option>
                <option value="manager">{roleName(lang, "manager")}</option>
              </select>
            )}
          </Field>
        )}
        <div>
          <button type="submit" className={ui.button} disabled={busy}>
            {t("Send the invitation", "निमंत्रण भेजें")}
          </button>
        </div>
        {sent && <p role="status">{t("The invitation is saved.", "निमंत्रण सहेजा गया।")}</p>}
      </form>
      {data.invites.length > 0 && (
        <ul className={ui.items}>
          {data.invites.map((invite) => (
            <li key={invite.id} className={`${ui.row} ${ui.between}`}>
              <span>
                {t(
                  `Sent ${day(invite.createdAt, lang)} by ${invite.invitedBy}, open until ${day(invite.endsAt, lang)}`,
                  `${invite.invitedBy} ने ${day(invite.createdAt, lang)} को भेजा, ${day(invite.endsAt, lang)} तक खुला`,
                )}
              </span>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => withdraw(invite.id)}
              >
                {t("Withdraw", "वापस लें")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Registrations({
  lang,
  data,
  leader,
  reload,
}: {
  lang: Language;
  data: OfficeData;
  leader: boolean;
  reload: () => void;
}) {
  const t = pick(lang);
  const kinds = data.office.kind === "builder" ? ["business", "rera_project"] : ["rera_agent", "business"];
  const [kind, setKind] = useState(kinds[0]!);
  const [number, setNumber] = useState("");
  const { error, run } = useAction();
  return (
    <section className={ui.section}>
      <h2>{t("Registrations of the office", "दफ़्तर के पंजीकरण")}</h2>
      <p className={ui.lead}>
        {t(
          "They count for the listings of everybody here, and stay when a person leaves.",
          "ये यहाँ सबके प्रस्तावों के लिए गिने जाते हैं, और किसी के जाने पर भी रहते हैं।",
        )}
      </p>
      <ul className={ui.items}>
        {data.registrations.map((row) => (
          <li key={row.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <strong>{checkName(lang, row.kind)}</strong>
              <Badge tone={toneOf(row.result)}>{resultName(lang, row.result)}</Badge>
            </div>
            {row.reference && <p>{row.reference}</p>}
          </li>
        ))}
      </ul>
      {leader && (
        <div className={ui.stack}>
          <Problem error={error} lang={lang} />
          <Field label={t("Kind of registration", "पंजीकरण का प्रकार")}>
            {(field) => (
              <select {...field} className={ui.input} value={kind} onChange={(event) => setKind(event.target.value)}>
                {kinds.map((key) => (
                  <option key={key} value={key}>
                    {checkName(lang, key)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("Registration number", "पंजीकरण नंबर")} fault={error?.fields?.reference}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                maxLength={60}
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            )}
          </Field>
          <DocumentUpload
            lang={lang}
            kind={kind === "business" ? "business_registration" : "rera_certificate"}
            label={t("Certificate", "प्रमाण पत्र")}
            onUploaded={(documentId) =>
              run(async () => {
                await api("/me/verifications", {
                  method: "POST",
                  body: { kind, documentId, forOffice: true, ...(number.trim() && { reference: number.trim() }) },
                });
                setNumber("");
                reload();
              })
            }
          />
        </div>
      )}
    </section>
  );
}

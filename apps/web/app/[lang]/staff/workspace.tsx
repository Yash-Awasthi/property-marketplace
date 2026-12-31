"use client";

import { useMemo, useState } from "react";
import { Badge, Choices, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime, money, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { actionName, propertyPart } from "@/lib/staff-text";
import {
  categoryName,
  checkName,
  fileKind,
  photoLabel,
  pick,
  reasonText,
  roleName,
  STAFF_REASONS,
  staffReason,
  statusName,
  typeName,
} from "@/lib/text";
import type { Workspace as Data } from "@/lib/types";
import { Around, Decide } from "./decide";
import { Complaint, Facts, type Row } from "./queues/complaints";
import { Separate } from "./separate";

/** The staff page of the property a case is about, when the case names one. */
export function propertyPath(lang: Language, row: Row): string | null {
  const about = ["property", "offer", "media", "review"].includes(row.subjectType) ? row.subjectId : null;
  const id = row.propertyId ?? row.offerId ?? about;
  return id ? `/${lang}/staff/property/${id}` : null;
}

/** The notice each action sends, in the words of the server's templates. */
const NOTICES = {
  hidden: ["Your offer is hidden until one check is settled.", "एक जाँच पूरी होने तक आपका प्रस्ताव छिपाया गया है।"],
  removed: [
    "Your offer was removed. Open it to see why and to appeal.",
    "आपका प्रस्ताव हटाया गया। कारण देखने और अपील के लिए खोलें।",
  ],
  photo: [
    "One of your photos was hidden. Open the offer to see why and to appeal.",
    "आपकी एक फ़ोटो छिपाई गई। कारण देखने और अपील के लिए प्रस्ताव खोलें।",
  ],
  review: [
    "One of your reviews was hidden. Open it to see why and to appeal.",
    "आपकी एक समीक्षा छिपाई गई। कारण देखने और अपील के लिए खोलें।",
  ],
  placeReview: [
    "Your review of a place is hidden. Open it to see why.",
    "जगह के बारे में आपकी समीक्षा छिपाई गई। कारण देखने के लिए खोलें।",
  ],
  frozen: [
    "New contact about a property of yours is paused while we check something. Open the offer to see why and to appeal.",
    "जाँच के दौरान आपकी एक संपत्ति पर नया संपर्क रोका गया है। कारण देखने और अपील के लिए प्रस्ताव खोलें।",
  ],
  undone: [
    "We took back a decision about something of yours. It can be seen again.",
    "हमने आपकी किसी चीज़ के बारे में लिया गया फ़ैसला वापस ले लिया है। वह फिर दिखाई दे रही है।",
  ],
  revoked: [
    "A passed check on your account was withdrawn. Open it to see why.",
    "आपके खाते की एक सही मानी गई जाँच वापस ली गई। कारण देखने के लिए खोलें।",
  ],
} as const;

interface Action {
  action: string;
  label: string;
  /** Left out when the person is told nothing. */
  notice?: keyof typeof NOTICES;
}

/** One action, a reason from the list, and what the person will read, before it is done. */
export function Actions({
  lang,
  title,
  path,
  actions,
  done,
}: {
  lang: Language;
  title: string;
  path: string;
  actions: Action[];
  done: () => void;
}) {
  const t = pick(lang);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const action = actions.find((item) => item.action === chosen);
  const send = async () => {
    const body = { action: chosen, reason, ...(note.trim() && { note: note.trim() }) };
    const saved = await run(async () => {
      await api(path, { method: "POST", body });
      return true;
    });
    if (saved) {
      setChosen(null);
      setReason("");
      setNote("");
      done();
    }
  };
  return (
    <details>
      <summary>{title}</summary>
      <div className={ui.stack}>
        <Choices
          label={t("What to do", "क्या करें")}
          value={chosen}
          options={actions.map((item) => [item.action, item.label] as const)}
          onChange={setChosen}
        />
        <Field label={t("Reason", "कारण")}>
          {(field) => (
            <select {...field} value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="">{t("Choose a reason", "कारण चुनें")}</option>
              {Object.keys(STAFF_REASONS).map((code) => (
                <option key={code} value={code}>
                  {staffReason(lang, code)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("Note for staff (optional)", "कर्मचारियों के लिए टिप्पणी (वैकल्पिक)")}>
          {(field) => (
            <textarea
              {...field}
              style={{ minHeight: 64 }}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
        {action?.notice && reason && (
          <div className={ui.note}>
            <p>
              <strong>{t("The person will be told", "व्यक्ति को यह बताया जाएगा")}</strong>
            </p>
            <p lang="en">
              {NOTICES[action.notice][0]} {staffReason("en", reason)}.
            </p>
            <p lang="hi">
              {NOTICES[action.notice][1]} {staffReason("hi", reason)}।
            </p>
          </div>
        )}
        <Problem error={error} lang={lang} />
        <button type="button" className={ui.button} disabled={busy || !action || !reason} onClick={send}>
          {t("Confirm", "पुष्टि करें")}
        </button>
      </div>
    </details>
  );
}

/** A check that passed earlier and turns out to be wrong. */
function Withdraw({ lang, title, path, done }: { lang: Language; title: string; path: string; done: () => void }) {
  const t = pick(lang);
  return (
    <details>
      <summary>{title}</summary>
      <p className={ui.note}>
        {t("The person will be told", "व्यक्ति को यह बताया जाएगा")}: {NOTICES.revoked[lang === "hi" ? 1 : 0]}
      </p>
      <Decide
        lang={lang}
        path={path}
        done={done}
        reasonLabel={t("Why the check is withdrawn", "जाँच वापस क्यों ली")}
        choices={[{ label: t("Withdraw the check", "जाँच वापस लें"), body: {}, danger: true }]}
      />
    </details>
  );
}

type Offer = Data["offers"][number] & {
  staffHold: string | null;
  papers: { id: string; kind: string; result: string; revokedAt: string | null }[];
};
type Full = Omit<Data, "offers" | "complaints"> & {
  offers: Offer[];
  complaints: (Data["complaints"][number] & { description: string; resolvedAt: string | null })[];
  verifications: {
    id: string;
    accountId: string;
    kind: string;
    result: string;
    expiresAt: string | null;
    revokedAt: string | null;
  }[];
  reviews: {
    id: string;
    subjectId: string;
    author: string;
    rating: number;
    body: string | null;
    hiddenReason: string | null;
  }[];
  offerHistory: { offerId: string; fromStatus: string | null; toStatus: string; recordedAt: string }[];
};

/** Everything about one property, and every action on it. */
export function Workspace({
  lang,
  id,
  myId,
  reviewer,
  admin,
}: {
  lang: Language;
  id: string;
  myId: string;
  reviewer: boolean;
  admin: boolean;
}) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Full>(`/staff/properties/${encodeURIComponent(id)}`);
  const [news, setNews] = useState("");
  const around = useMemo(() => ({ say: setNews, refused: () => {} }), []);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const { property } = data;
  const own = data.offers.some((offer) => offer.sellerId === myId);
  const act = reviewer && !own;
  return (
    <Around.Provider value={around}>
      {news && (
        <p role="status" className={ui.note}>
          {news}
        </p>
      )}
      <h2>{property.typedAddress}</h2>
      <Facts
        rows={[
          [t("Type", "प्रकार"), typeName(lang, property.type)],
          [t("Area", "क्षेत्रफल"), sizeOf(property, lang)],
          [t("PIN code", "पिन कोड"), property.pinCode],
          [t("Khasra", "खसरा"), property.identity.khasra],
          [t("RERA number", "रेरा नंबर"), property.identity.reraNumber],
          [t("Frozen", "रोकी गई"), property.status === "frozen" && t("Yes", "हाँ")],
        ]}
      />
      <p className={ui.row}>
        <a href={`/${lang}/property/${property.id}`}>{t("Public page", "सार्वजनिक पेज")}</a>
        {admin && !own && (
          <a href={`/${lang}/staff/top/${property.id}`}>{t("Put it on top of the results", "नतीजों में सबसे ऊपर रखें")}</a>
        )}
      </p>
      {own && reviewer && (
        <p className={ui.note}>
          {t("You sell this property, so somebody else must act on it.", "यह आपकी संपत्ति है, इसलिए कोई और कार्रवाई करेगा।")}
        </p>
      )}
      {act && (
        <Actions
          lang={lang}
          title={t("Act on the whole property", "पूरी संपत्ति पर कार्रवाई")}
          path={`/staff/properties/${property.id}/action`}
          done={reload}
          actions={[
            property.status === "frozen"
              ? { action: "release", label: t("Release it", "रोक हटाएँ"), notice: "undone" }
              : { action: "freeze", label: t("Freeze new contact", "नया संपर्क रोकें"), notice: "frozen" },
          ]}
        />
      )}

      {own ? (
        <>
          <h2>{t("Reports", "शिकायतें")}</h2>
          <p>
            {t(
              "You sell this property, so a colleague answers the reports about it.",
              "यह आपकी संपत्ति है, इसलिए इसके बारे में शिकायतों का जवाब कोई सहकर्मी देता है।",
            )}
          </p>
        </>
      ) : (
        <Reports lang={lang} data={data} reviewer={reviewer} done={reload} />
      )}

      <h2>{t("Offers", "प्रस्ताव")}</h2>
      <ul className={ui.items}>
        {data.offers.map((offer) => (
          <li key={offer.id}>
            <OfferPart
              lang={lang}
              offer={offer}
              act={act}
              done={reload}
              // Only beside another seller can an offer be given a page of its own.
              shared={data.offers.some(
                (other) =>
                  other.sellerId !== offer.sellerId && ["draft", "checking", "live", "paused"].includes(other.status),
              )}
            />
          </li>
        ))}
      </ul>

      <h2>{t("Checks of the sellers", "विक्रेताओं की जाँचें")}</h2>
      <ul className={ui.items}>
        {data.verifications.map((check) => (
          <li key={check.id}>
            <p>
              {data.offers.find((offer) => offer.sellerId === check.accountId)?.sellerName}:{" "}
              {checkName(lang, check.kind)}{" "}
              <Badge tone={toneOf(check.result)}>{statusName(lang, check.revokedAt ? "revoked" : check.result)}</Badge>
            </p>
            {check.expiresAt && (
              <p className={ui.help}>
                {t("Ends on", "अंतिम तारीख")} {day(check.expiresAt, lang)}
              </p>
            )}
            {act && check.result === "passed" && !check.revokedAt && (
              <Withdraw
                lang={lang}
                title={t("This check was wrong", "यह जाँच गलत थी")}
                path={`/staff/verifications/${check.id}/revoke`}
                done={reload}
              />
            )}
          </li>
        ))}
      </ul>

      {data.reviews.length > 0 && (
        <>
          <h2>{t("Reviews of the sellers", "विक्रेताओं की समीक्षाएँ")}</h2>
          <ul className={ui.items}>
            {data.reviews.map((review) => (
              <li key={review.id}>
                <p>
                  {review.author}, {review.rating}/5
                  {review.hiddenReason && ` (${statusName(lang, "hidden")}: ${staffReason(lang, review.hiddenReason)})`}
                </p>
                <p>{review.body}</p>
                {act && (
                  <Actions
                    lang={lang}
                    title={t("Act on this review", "इस समीक्षा पर कार्रवाई")}
                    path={`/staff/reviews/${review.id}/action`}
                    done={reload}
                    actions={[
                      review.hiddenReason
                        ? { action: "show", label: t("Show it again", "फिर दिखाएँ"), notice: "undone" }
                        : { action: "hide", label: t("Hide it", "छिपाएँ"), notice: "review" },
                    ]}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <History lang={lang} data={data} />
    </Around.Provider>
  );
}

function Reports({ lang, data, reviewer, done }: { lang: Language; data: Full; reviewer: boolean; done: () => void }) {
  const t = pick(lang);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <h2>{t("Reports", "शिकायतें")}</h2>
      {data.complaints.length === 0 && <p>{t("No reports.", "कोई शिकायत नहीं।")}</p>}
      <ul className={ui.items}>
        {data.complaints.map((complaint) => (
          <li key={complaint.number}>
            <p>
              <strong>
                {complaint.number}, {categoryName(lang, complaint.category)}
              </strong>{" "}
              {complaint.resolvedAt ? (
                <Badge>{statusName(lang, complaint.outcome ?? "")}</Badge>
              ) : (
                <Badge tone="wait">
                  {t("Decide by", "फ़ैसला करें")} {dayTime(complaint.resolveBy, lang)}
                </Badge>
              )}
            </p>
            <p>{complaint.description}</p>
            {!complaint.resolvedAt &&
              (open === complaint.number ? (
                <Complaint lang={lang} number={String(complaint.number)} reviewer={reviewer} inside={done} />
              ) : (
                <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setOpen(complaint.number)}>
                  {t("Answer this report", "इस शिकायत का जवाब दें")}
                </button>
              ))}
          </li>
        ))}
      </ul>
    </>
  );
}

function OfferPart({
  lang,
  offer,
  act,
  done,
  shared,
}: {
  lang: Language;
  offer: Offer;
  act: boolean;
  done: () => void;
  shared: boolean;
}) {
  const t = pick(lang);
  const open = ["checking", "live", "paused"].includes(offer.status);
  const remove: Action = { action: "remove", label: t("Remove it", "हटाएँ"), notice: "removed" };
  const resume: Action = { action: "resume", label: t("Let it show again", "फिर दिखने दें"), notice: "undone" };
  const pause: Action = { action: "pause", label: t("Pause it", "रोकें"), notice: "hidden" };
  // The hold stays on an offer that its seller closed since.
  const actions = [offer.staffHold ? resume : open && pause, open && remove].filter((one): one is Action =>
    Boolean(one),
  );
  return (
    <>
      <h3>
        {offer.sellerName}, {roleName(lang, offer.sellerRole)}{" "}
        <Badge tone={toneOf(offer.status)}>{statusName(lang, offer.status)}</Badge>
      </h3>
      <Facts
        rows={[
          [t("Price", "कीमत"), offer.pricePaise !== null && money(offer.pricePaise, lang)],
          [t("Description", "विवरण"), offer.description],
          [t("Account", "खाता"), offer.sellerStatus !== "active" && statusName(lang, offer.sellerStatus)],
          [
            t("Paused by staff", "कर्मचारी ने रोका"),
            offer.staffHold && staffReason(lang, offer.staffHold.slice("staff:".length)),
          ],
        ]}
      />
      <ul>
        {offer.checks.map((check) => (
          <li key={check.kind}>
            {checkName(lang, check.kind)}: {statusName(lang, check.result)}
            {check.reason && `, ${reasonText(lang, check.reason)}`}
          </li>
        ))}
      </ul>
      {(["authority", "papers"] as const).map((part) =>
        offer[part].map((paper) => (
          <div key={paper.id}>
            <p>
              {part === "authority"
                ? checkName(lang, paper.kind)
                : (offer.checklist.find((item) => item.kind === paper.kind)?.[lang] ?? paper.kind.replaceAll("_", " "))}
              : {statusName(lang, paper.revokedAt ? "revoked" : paper.result)}
            </p>
            {act && paper.result === "passed" && !paper.revokedAt && (
              <Withdraw
                lang={lang}
                title={t("This paper should not have passed", "यह कागज़ सही नहीं माना जाना था")}
                path={`/staff/${part}/${paper.id}/revoke`}
                done={done}
              />
            )}
          </div>
        )),
      )}
      {act && actions.length > 0 && (
        <Actions
          lang={lang}
          title={t("Act on this offer", "इस प्रस्ताव पर कार्रवाई")}
          path={`/staff/offers/${offer.id}/action`}
          actions={actions}
          done={done}
        />
      )}
      {act && shared && <Separate lang={lang} offerId={offer.id} done={done} />}
      <Files lang={lang} media={offer.media} act={act} done={done} />
    </>
  );
}

function Files({ lang, media, act, done }: { lang: Language; media: Offer["media"]; act: boolean; done: () => void }) {
  const t = pick(lang);
  if (!media.length) return null;
  return (
    <ul className={ui.items}>
      {(media as (Offer["media"][number] & { hiddenUntil: string | null })[]).map((file) => {
        const hidden = Boolean(file.hiddenUntil) && new Date(file.hiddenUntil!) > new Date();
        const kept = ["kept_aside", "removed_by_order"].includes(file.rejectedReason ?? "");
        const picture = file.state === "ready" && file.kind === "photo" ? file.variants[0]?.url : undefined;
        const remove: Action = { action: "remove", label: t("Remove it for good", "हमेशा के लिए हटाएँ"), notice: "photo" };
        const actions: Action[] = hidden
          ? [{ action: "show", label: t("Show it again", "फिर दिखाएँ"), notice: "undone" }, remove]
          : file.state === "ready"
            ? [{ action: "hide", label: t("Hide it", "छिपाएँ"), notice: "photo" }, remove]
            : [remove];
        return (
          <li key={file.id}>
            {picture && <img src={picture} alt={photoLabel(lang, file.label ?? "")} width={140} loading="lazy" />}
            <p>
              {file.label ? photoLabel(lang, file.label) : fileKind(lang, file.kind)}:{" "}
              {statusName(lang, hidden ? "hidden" : file.state)}
              {file.rejectedReason && `, ${reasonText(lang, file.rejectedReason)}`}
            </p>
            {act && !kept && (
              <Actions
                lang={lang}
                title={t("Act on this file", "इस फ़ाइल पर कार्रवाई")}
                path={`/staff/media/${file.id}/action`}
                actions={actions}
                done={done}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function History({ lang, data }: { lang: Language; data: Full }) {
  const t = pick(lang);
  return (
    <details>
      <summary>{t("History", "इतिहास")}</summary>
      <ul className={ui.items}>
        {data.corrections.map((correction) => (
          <li key={correction.id}>
            {day(correction.createdAt, lang)}: {t("Correction", "सुधार")} (
            {Object.keys(correction.proposed)
              .map((part) => propertyPart(lang, part))
              .join(", ")}
            ), {statusName(lang, correction.result)}
          </li>
        ))}
        {data.history.map((change) => (
          <li key={`property-${change.recordedAt}`}>
            {dayTime(change.recordedAt, lang)}: {t("Property changed", "संपत्ति बदली गई")} (
            {Object.keys(change.after)
              .map((part) => propertyPart(lang, part))
              .join(", ")}
            )
          </li>
        ))}
        {data.offerHistory.map((event) => (
          <li key={`${event.offerId}-${event.recordedAt}-${event.toStatus}`}>
            {dayTime(event.recordedAt, lang)}: {data.offers.find((offer) => offer.id === event.offerId)?.sellerName},{" "}
            {statusName(lang, event.toStatus)}
          </li>
        ))}
        {data.audit.map((event, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the log has no key of its own and is only shown
          <li key={index}>
            {dayTime(event.recordedAt, lang)}: {event.actor ?? t("Program", "प्रोग्राम")},{" "}
            {actionName(lang, event.action)}
            {event.reason && `, ${staffReason(lang, event.reason)}`}
          </li>
        ))}
      </ul>
    </details>
  );
}

"use client";

import { Badge, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { pick, staffReason } from "@/lib/text";
import { knownText, livedText, ratingsText } from "../../locality/[id]/rated";
import { Actions } from "../workspace";
import type { Row } from "./complaints";

function Decision({ lang, id, state, done }: { lang: Language; id: string; state: string; done: () => void }) {
  const t = pick(lang);
  return (
    <Actions
      lang={lang}
      title={t("Decide about this review", "इस समीक्षा पर फ़ैसला")}
      path={`/staff/place-reviews/${id}/action`}
      actions={[
        ...(state === "shown"
          ? []
          : [
              {
                action: "show",
                label: t("Show it", "दिखाएँ"),
                ...(state === "hidden" && { notice: "undone" as const }),
              },
            ]),
        ...(state === "hidden"
          ? []
          : [{ action: "hide", label: t("Hide it", "छिपाएँ"), notice: "placeReview" as const }]),
      ]}
      done={done}
    />
  );
}

function Text({ lang, review }: { lang: Language; review: Row }) {
  const t = pick(lang);
  return (
    <>
      <h2>
        <a href={`/${lang}/locality/${review.localityId}`}>{t(review.nameEn, review.nameHi ?? review.nameEn)}</a>
      </h2>
      <p className={ui.help}>{review.author}</p>
      <p>{review.body}</p>
    </>
  );
}

export function PlaceReviewRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  return (
    <>
      <Text lang={lang} review={row} />
      <p className={ui.help}>
        {livedText(lang, row as never)}. {knownText(lang, row.knownBy)}
      </p>
      <p>{ratingsText(lang, row as never)}</p>
      <Decision lang={lang} id={row.id} state="waiting" done={done} />
    </>
  );
}

/** The review a report or an appeal is about. */
export function PlaceReviewCase({ lang, id, reviewer }: { lang: Language; id: string; reviewer: boolean }) {
  const { data, error, reload } = useLoad<Row>(`/staff/place-reviews/${id}`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      <Text lang={lang} review={data} />
      {data.state === "hidden" && <Badge tone="bad">{staffReason(lang, data.hiddenReason)}</Badge>}
      {reviewer && <Decision lang={lang} id={data.id} state={data.state} done={reload} />}
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { MapGround } from "@/components/bones";
import { Field } from "@/components/forms";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import dynamic from "@/lib/dynamic";
import { fieldText } from "@/lib/field-text";
import { latin } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

/** Longitude, then latitude: the bounds the server accepts. */
const INDIA = [
  [68, 98],
  [6, 38],
] as const;
const inIndia = (axis: 0 | 1, value: number) => value >= INDIA[axis][0] && value <= INDIA[axis][1];
/** About five metres. A pin nearer than this to the middle of the place has not been placed. */
const UNMOVED = 5e-5;

type Fault = "denied" | "unavailable" | "slow" | "none" | "outside" | null;

export function PinStep({
  lang,
  centre,
  at,
  placed,
  onMove,
  onPlaced,
}: {
  lang: Language;
  centre: Spot;
  at: Spot | null;
  placed: boolean;
  onMove: (at: Spot, from: "map" | "device") => void;
  onPlaced: (placed: boolean) => void;
}) {
  const t = pick(lang);
  const [fault, setFault] = useState<Fault>(null);
  const [finding, setFinding] = useState(false);
  const spot = at ?? centre;
  const moved = Boolean(at) && [0, 1].some((axis) => Math.abs(spot[axis]! - centre[axis]!) > UNMOVED);
  const faults = {
    denied: t(
      "This site may not see your location. Allow it in the browser settings, or move the map.",
      "इस साइट को आपकी जगह देखने की अनुमति नहीं है। ब्राउज़र की सेटिंग में अनुमति दें, या नक्शा खिसकाएँ।",
    ),
    unavailable: t(
      "Your phone could not find where you are. Turn location on, or move the map.",
      "आपका फ़ोन आपकी जगह नहीं ढूँढ पाया। लोकेशन चालू करें, या नक्शा खिसकाएँ।",
    ),
    slow: t(
      "Finding your location took too long. Try again, or move the map.",
      "आपकी जगह ढूँढने में बहुत समय लगा। फिर कोशिश करें, या नक्शा खिसकाएँ।",
    ),
    none: t(
      "This browser cannot give your location. Move the map instead.",
      "यह ब्राउज़र आपकी जगह नहीं बता सकता। नक्शा खिसकाएँ।",
    ),
    outside: fieldText(lang, { code: "outside_india" }),
  };

  const locate = () => {
    if (!navigator.geolocation) return setFault("none");
    setFault(null);
    setFinding(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFinding(false);
        if (inIndia(0, coords.longitude) && inIndia(1, coords.latitude)) {
          onMove([coords.longitude, coords.latitude], "device");
        } else setFault("outside");
      },
      ({ code }) => {
        setFinding(false);
        setFault(code === 1 ? "denied" : code === 3 ? "slow" : "unavailable");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  return (
    <div className={ui.stack}>
      <div>
        <h3>{t("Put the pin on the exact spot", "निशान सही जगह पर रखें")}</h3>
        <p className={ui.help}>
          {t(
            "Move the map until the point of the pin is on the property. Then press the button below the map.",
            "नक्शा खिसकाएँ, जब तक निशान की नोक संपत्ति पर न आ जाए। फिर नक्शे के नीचे वाला बटन दबाएँ।",
          )}
        </p>
      </div>
      <PlaceMap
        lang={lang}
        label={t("Map for placing the pin", "निशान लगाने का नक्शा")}
        center={spot}
        zoom={16}
        onPin={(next) => {
          // Zooming with the buttons reports the same spot and must not undo the yes.
          if (next.some((value, axis) => Math.abs(value - spot[axis]!) > 1e-6)) onMove(next, "map");
        }}
      />
      {placed ? (
        <p role="status">{t("The pin is placed.", "निशान लग गया है।")}</p>
      ) : (
        <button type="button" className={ui.button} disabled={!moved} onClick={() => onPlaced(true)}>
          {t("The pin is on the property", "निशान संपत्ति पर है")}
        </button>
      )}
      <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={finding} onClick={locate}>
        {finding
          ? t("Finding your location", "आपकी जगह ढूँढी जा रही है")
          : t("I am there now: use my location", "मैं अभी वहीं हूँ: मेरी जगह लें")}
      </button>
      {fault && (
        <p className={ui.fault} role="alert">
          {faults[fault]}
        </p>
      )}
      <div className={ui.two}>
        {([1, 0] as const).map((axis) => (
          <Coordinate
            key={axis}
            lang={lang}
            axis={axis}
            value={spot[axis]}
            onValue={(value) => {
              if (value === null) return onPlaced(false);
              const next: Spot = [...spot];
              next[axis] = value;
              onMove(next, "map");
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Keeps what is typed, so a number can be cleared and written again. */
function Coordinate({
  lang,
  axis,
  value,
  onValue,
}: {
  lang: Language;
  axis: 0 | 1;
  value: number;
  onValue: (value: number | null) => void;
}) {
  const t = pick(lang);
  const shown = (number: number) => String(Math.round(number * 1e6) / 1e6);
  const [text, setText] = useState(() => shown(value));
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new value from outside replaces the text
  useEffect(() => {
    if (Number(text) !== value) setText(shown(value));
  }, [value]);
  const number = Number(text);
  const outside = text.trim() !== "" && !(Number.isFinite(number) && inIndia(axis, number));
  return (
    <Field
      label={axis ? t("Latitude", "अक्षांश") : t("Longitude", "देशांतर")}
      fault={outside ? fieldText(lang, { code: "outside_india" }) : undefined}
    >
      {(field) => (
        <input
          {...field}
          className={ui.input}
          inputMode="decimal"
          required
          value={text}
          onChange={(event) => {
            const next = latin(event.target.value);
            setText(next);
            const typed = Number(next);
            onValue(next.trim() && inIndia(axis, typed) ? typed : null);
          }}
        />
      )}
    </Field>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import type { Bounds, Spot } from "@/lib/map-supplier";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./map.module.css";
import { type Choice, Picker } from "./picker";

interface Named {
  name: string;
  hi?: string;
}
interface Area extends Named {
  box: Bounds;
}
interface District extends Named {
  areas: Area[];
}
interface State extends Named {
  file: string;
  box: Bounds;
}
export interface Picked {
  name: string;
  box: Bounds;
  /** The outline of a tehsil. Some new ones have none yet. */
  ring?: Spot[];
}

const get = async <T,>(file: string) => {
  const reply = await fetch(`/map-areas/${file}.json`);
  if (!reply.ok) throw new Error(`Areas: ${reply.status}`);
  return (await reply.json()) as T;
};
const holds = ([west, south, east, north]: Bounds, [lng, lat]: Spot) =>
  lng >= west && lng <= east && lat >= south && lat <= north;
const around = (areas: Area[]): Bounds => [
  Math.min(...areas.map(({ box }) => box[0])),
  Math.min(...areas.map(({ box }) => box[1])),
  Math.max(...areas.map(({ box }) => box[2])),
  Math.max(...areas.map(({ box }) => box[3])),
];

/** Moves the map to a state, a district or a tehsil. Only the lists of one state are loaded at a time. */
export function MapArea({
  lang,
  near,
  onArea,
}: {
  lang: Language;
  /** Where the map opened, so that the list begins with its state. */
  near: Spot;
  onArea: (picked: Picked) => void;
}) {
  const t = pick(lang);
  const [states, setStates] = useState<State[]>([]);
  const [state, setState] = useState("");
  const [districts, setDistricts] = useState<District[]>([]);
  const [district, setDistrict] = useState("");
  const [area, setArea] = useState("");
  const [failed, setFailed] = useState(false);
  /** Only the answer to the last choice counts. */
  const turn = useRef(0);
  const said = (item: Named) => (lang === "hi" && item.hi) || item.name;
  const tried = (work: () => Promise<void>) => {
    setFailed(false);
    work().catch(() => setFailed(true));
  };

  const start = async () => {
    const now = ++turn.current;
    const list = await get<State[]>("index");
    if (now !== turn.current) return;
    setStates(list);
    // The boxes of neighbours overlap, so the lists of the smaller one are looked at first.
    const size = ({ box }: State) => (box[2] - box[0]) * (box[3] - box[1]);
    for (const { file } of list.filter(({ box }) => holds(box, near)).sort((a, b) => size(a) - size(b))) {
      const inside = await get<District[]>(file);
      if (now !== turn.current) return;
      if (!inside.some(({ areas }) => areas.some(({ box }) => holds(box, near)))) continue;
      setState(file);
      setDistricts(inside);
      return;
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the lists begin where the map opened
  useEffect(() => {
    tried(start);
    return () => {
      turn.current++;
    };
  }, []);

  const chosen = districts.find(({ name }) => name === district);
  const chooseState = async (file: string) => {
    const next = states.find((item) => item.file === file);
    if (!next) return;
    const now = ++turn.current;
    setState(file);
    setDistrict("");
    setArea("");
    setDistricts([]);
    onArea({ name: said(next), box: next.box });
    const inside = await get<District[]>(file);
    if (now === turn.current) setDistricts(inside);
  };
  const chooseDistrict = (name: string) => {
    turn.current++;
    setDistrict(name);
    setArea("");
    const next = districts.find((item) => item.name === name);
    if (next) onArea({ name: said(next), box: around(next.areas) });
  };
  const chooseArea = async (name: string) => {
    if (!chosen) return;
    const next = chosen.areas.find((item) => item.name === name);
    if (!next) return chooseDistrict(district);
    const now = ++turn.current;
    setArea(name);
    const rings = await get<Record<string, Record<string, Spot[]>>>(`outlines/${state}`).catch(() => null);
    if (now === turn.current) onArea({ name: said(next), box: next.box, ring: rings?.[district]?.[name] });
  };

  const asChoice = (item: Named, value: string): Choice => ({
    value,
    text: said(item),
    also: lang === "hi" ? item.name : item.hi,
  });
  const none = t("Nothing with this name.", "इस नाम से कुछ नहीं मिला।");

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be measured by a container query
    <div className={styles.area} role="group" aria-label={t("Go to an area", "किसी इलाके पर जाएँ")}>
      <div>
        <Picker
          label={t("State", "राज्य")}
          value={state}
          choices={states.map((item) => asChoice(item, item.file))}
          find={t("Find a state", "राज्य खोजें")}
          none={none}
          onChange={(file) => tried(() => chooseState(file))}
        />
        <Picker
          label={t("District", "ज़िला")}
          value={district}
          choices={districts.map((item) => asChoice(item, item.name))}
          find={t("Find a district", "ज़िला खोजें")}
          none={none}
          onChange={chooseDistrict}
        />
        <Picker
          label={t("Tehsil", "तहसील")}
          value={area}
          choices={[
            ...(area ? [{ value: "", text: t("Whole district", "पूरा ज़िला") }] : []),
            ...(chosen?.areas ?? []).map((item) => asChoice(item, item.name)),
          ]}
          find={t("Find a tehsil", "तहसील खोजें")}
          none={none}
          onChange={(name) => tried(async () => chooseArea(name))}
        />
        {failed && (
          <p role="alert">
            {t("The list of areas could not be loaded. Try again.", "इलाकों की सूची लोड नहीं हो सकी। फिर कोशिश करें।")}
          </p>
        )}
      </div>
    </div>
  );
}

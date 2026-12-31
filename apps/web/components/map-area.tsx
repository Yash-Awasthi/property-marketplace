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
  /** Its outline is made from its villages, because none is published yet. */
  joined?: boolean;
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
  /** Its outline. Groups of islands have none. */
  ring?: Spot[];
}

const get = async <T,>(file: string) => {
  const reply = await fetch(`/map-areas/${file}.json`);
  if (!reply.ok) throw new Error(`Areas: ${reply.status}`);
  return (await reply.json()) as T;
};
/** By district and tehsil. An empty tehsil is the whole district, and an empty district the state. */
type Rings = Record<string, Record<string, Spot[]> | undefined>;
/** Without the outlines the map still moves. */
const outlines = (state: string) => get<Rings>(`outlines/${state}`).catch((): Rings => ({}));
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
  const [edge, setEdge] = useState<"joined" | "unknown">();
  /** Only the answer to the last choice counts. */
  const turn = useRef(0);
  const said = (item: Named) => (lang === "hi" && item.hi) || item.name;
  const tried = (work: () => Promise<void>) => {
    setFailed(false);
    setEdge(undefined);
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
    const [inside, rings] = await Promise.all([get<District[]>(file), outlines(file)]);
    if (now !== turn.current) return;
    setDistricts(inside);
    onArea({ name: said(next), box: next.box, ring: rings[""]?.[""] });
  };
  const chooseDistrict = async (name: string) => {
    const now = ++turn.current;
    setDistrict(name);
    setArea("");
    const next = districts.find((item) => item.name === name);
    if (!next) return;
    const rings = await outlines(state);
    if (now === turn.current) onArea({ name: said(next), box: around(next.areas), ring: rings[name]?.[""] });
  };
  const chooseArea = async (name: string) => {
    if (!chosen) return;
    const next = chosen.areas.find((item) => item.name === name);
    if (!next) return chooseDistrict(district);
    const now = ++turn.current;
    setArea(name);
    const { [district]: rings } = await outlines(state);
    if (now !== turn.current) return;
    const ring = rings?.[name];
    setEdge(ring ? (next.joined ? "joined" : undefined) : "unknown");
    if (ring) onArea({ name: said(next), box: next.box, ring });
    else onArea({ name: said(chosen), box: around(chosen.areas), ring: rings?.[""] });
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
          // The state is filled in at the start, and people move the map away from what they chose.
          again
          onChange={(file) => tried(() => chooseState(file))}
        />
        <Picker
          label={t("District", "ज़िला")}
          value={district}
          choices={districts.map((item) => asChoice(item, item.name))}
          find={t("Find a district", "ज़िला खोजें")}
          none={none}
          again
          onChange={(name) => tried(() => chooseDistrict(name))}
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
          again
          onChange={(name) => tried(async () => chooseArea(name))}
        />
        {edge && (
          <p role="status">
            {edge === "joined"
              ? t(
                  "This edge is joined from the tehsil's villages. In towns and forests it is approximate.",
                  "यह सीमा तहसील के गाँवों को जोड़कर बनी है। शहरों और जंगलों में यह अनुमानित है।",
                )
              : t(
                  "The edge of this tehsil is not known yet, so the edge of its district is shown.",
                  "इस तहसील की सीमा अभी मालूम नहीं है, इसलिए इसके ज़िले की सीमा दिखाई गई है।",
                )}
          </p>
        )}
        {failed && (
          <p role="alert">
            {t("The list of areas could not be loaded. Try again.", "इलाकों की सूची लोड नहीं हो सकी। फिर कोशिश करें।")}
          </p>
        )}
      </div>
    </div>
  );
}

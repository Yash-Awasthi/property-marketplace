/**
 * The picture shown beside a shared link, in both languages. It takes ids and fixed words only, so it
 * cannot be made to say anything else. No photo of a listing is used.
 */
import { join } from "node:path";
import sharp from "sharp";
import { COPY } from "@/lib/copy";
import { priceRange } from "@/lib/format";
import { type Intent, idAtEnd, type Kind, PLACE_KINDS, placeHeading, placeName } from "@/lib/paths";
import { loadOrNull } from "@/lib/server-api";
import { LANGUAGES, type Language, SITE_NAME } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { PageData } from "../[lang]/property/[id]/shown";

const FONTS = ["anek-latin.ttf", "anek-devanagari-650.ttf"].map((file) => join(process.cwd(), "fonts", file));

/** Pango knows a font once a call has named its file. */
let ready: Promise<unknown> | undefined;
const fonts = () => {
  ready ??= Promise.all(
    FONTS.map((fontfile) =>
      sharp({ text: { text: "a", fontfile, font: "Anek Latin" } })
        .png()
        .toBuffer(),
    ),
  );
  return ready;
};

interface Words {
  heading: string;
  price?: string;
}

const line = async (text: string, size: number, colour: string) => {
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const drawn = sharp({
    text: {
      text: `<span foreground="${colour}">${safe}</span>`,
      font: `Anek Latin, Anek Devanagari SemiBold ${size}`,
      width: 1040,
      rgba: true,
      dpi: 72,
    },
  });
  return drawn.png().toBuffer({ resolveWithObject: true });
};

async function picture(both: Words[]) {
  await fonts();
  const layers: { input: Buffer; top: number; left: number }[] = [];
  let top = 60;
  const add = async (text: string, size: number, colour: string, gap: number) => {
    const { data, info } = await line(text, size, colour);
    layers.push({ input: data, top, left: 80 });
    top += info.height + gap;
  };
  await add(SITE_NAME, 36, "#1d6b5c", 36);
  for (const { heading, price } of both) {
    await add(heading, 52, "#14232b", 14);
    if (price) await add(price, 40, "#41545d", 0);
    top += 44;
  }
  return sharp({ create: { width: 1200, height: 630, channels: 3, background: "#dcebef" } })
    .composite(layers)
    .png({ palette: true })
    .toBuffer();
}

const KEPT = 200;
const AT_ONCE = 2;
const drawn = new Map<string, Promise<Buffer>>();
let drawing = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (drawing >= AT_ONCE) await new Promise<void>((next) => waiting.push(next));
  else drawing++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    // The place goes on to the one who waits.
    if (next) next();
    else drawing--;
  }
}

/** One picture for the same words, whatever else the address says. The oldest goes first. */
function kept(both: Words[]) {
  const key = JSON.stringify(both);
  let made = drawn.get(key);
  if (!made) {
    made = inTurn(() => picture(both));
    made.catch(() => drawn.delete(key));
    drawn.set(key, made);
    if (drawn.size > KEPT) drawn.delete(drawn.keys().next().value!);
  }
  return made;
}

async function ofProperty(id: string, lang: Language): Promise<Words | null> {
  const property = await loadOrNull<PageData>(`/properties/${id}`, lang);
  if (!property || property.movedTo) return null;
  const t = pick(lang);
  const place = placeName(lang, property);
  const rooms = property.bedrooms ? t(`, ${property.bedrooms} BHK`, `, ${property.bedrooms} बीएचके`) : "";
  const prices = (["sale", "rent"] as const).flatMap((intent) => {
    const all = property.sellers
      .filter((seller) => seller.intent === intent)
      .flatMap((seller) => seller.pricePaise ?? []);
    if (!all.length) return [];
    const range = priceRange(Math.min(...all), Math.max(...all), lang, intent === "rent");
    return [`${range} ${intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}`];
  });
  return { heading: `${typeName(lang, property.type)}${rooms}, ${place}`, price: prices.join(" · ") };
}

async function ofPlace(id: string, type: Kind, intent: Intent, lang: Language): Promise<Words | null> {
  const found = await loadOrNull<{
    place: Parameters<typeof placeName>[1];
    low: number | null;
    high: number | null;
  }>(`/localities/${id}/listings?type=${type}&intent=${intent}`, lang);
  if (!found) return null;
  return {
    heading: placeHeading(lang, type, intent, found.place),
    price: found.low === null ? undefined : priceRange(found.low, found.high!, lang, intent === "rent"),
  };
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const property = query.get("property");
  const place = query.get("place");
  const type = query.get("type") ?? "";
  const intent = query.get("intent") === "rent" ? "rent" : "sale";
  const words = (lang: Language): Promise<Words | null> | Words => {
    if (property !== null) return idAtEnd(property) === property ? ofProperty(property, lang) : Promise.resolve(null);
    if (place !== null) {
      const known = idAtEnd(place) === place && Object.hasOwn(PLACE_KINDS, type);
      return known ? ofPlace(place, type as Kind, intent, lang) : Promise.resolve(null);
    }
    return { heading: COPY[lang].title };
  };
  const both = await Promise.all(LANGUAGES.map(words)).catch(() => null);
  if (!both) return new Response(null, { status: 503, headers: { "retry-after": "600" } });
  if (both.some((found) => !found)) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await kept(both as Words[])), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" },
  });
}

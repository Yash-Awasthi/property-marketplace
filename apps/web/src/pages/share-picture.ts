/**
 * The picture shown beside a shared link, in both languages. It takes ids and fixed words only, so it
 * cannot be made to say anything else. The photo is always the same one, never that of a listing.
 */
import { join } from "node:path";
import type { APIRoute } from "astro";
import sharp from "sharp";
import type { PageData } from "@/app/[lang]/property/[id]/shown";
import { COPY } from "@/lib/copy";
import { askedPrice, priceRange } from "@/lib/format";
import { homeName, type Intent, idAtEnd, type Kind, PLACE_KINDS, placeHeading, placeName } from "@/lib/paths";
import { pick } from "@/lib/pick";
import { type Get, missing, reader } from "@/lib/server-api";
import { LANGUAGES, type Language, SITE_NAME } from "@/lib/site";

const FONTS = ["schibsted-grotesk.ttf", "noto-devanagari-650.ttf"].map((file) => join(process.cwd(), "fonts", file));

/** Pango knows a font once a call has named its file. */
let ready: Promise<unknown> | undefined;
const fonts = () => {
  ready ??= Promise.all(
    FONTS.map((fontfile) =>
      sharp({ text: { text: "a", fontfile, font: "Schibsted Grotesk" } })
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
      font: `Schibsted Grotesk SemiBold, Noto Sans Devanagari SemiBold ${size}`,
      width: 760,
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
  await add(SITE_NAME, 36, "#ffd9a1", 36);
  for (const { heading, price } of both) {
    await add(heading, 52, "#ffffff", 14);
    if (price) await add(price, 40, "#f3d5de", 0);
    top += 44;
  }
  return sharp(join(process.cwd(), "fonts", "share.jpg"))
    .composite(layers)
    .jpeg({ quality: 84 })
    .toBuffer();
}

const KEPT = 200;
const AT_ONCE = 2;
const MOST_WAITING = 50;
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
function kept(both: Words[]): Promise<Buffer> | null {
  const key = JSON.stringify(both);
  let made = drawn.get(key);
  if (!made) {
    if (waiting.length >= MOST_WAITING) return null;
    made = inTurn(() => picture(both));
    made.catch(() => drawn.delete(key));
    drawn.set(key, made);
    if (drawn.size > KEPT) drawn.delete(drawn.keys().next().value!);
  }
  return made;
}

async function ofProperty(id: string, lang: Language, get: Get): Promise<Words | null> {
  const property = await get<PageData>(`/properties/${id}`).catch(missing);
  if (!property || property.movedTo) return null;
  const t = pick(lang);
  const place = placeName(lang, property);
  const prices = (["sale", "rent"] as const).flatMap((intent) => {
    const all = property.sellers
      .filter((seller) => seller.intent === intent)
      .flatMap((seller) => seller.pricePaise ?? []);
    if (!all.length) return [];
    const range = askedPrice(property.type, Math.min(...all), Math.max(...all), lang, intent === "rent");
    return [`${range} ${intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}`];
  });
  const intents = property.sellers.map((seller) => seller.intent as Intent);
  return { heading: homeName(lang, property, place, intents), price: prices.join(" · ") };
}

async function ofPlace(id: string, type: Kind, intent: Intent, lang: Language, get: Get): Promise<Words | null> {
  const found = await get<{
    place: Parameters<typeof placeName>[1];
    low: number | null;
    high: number | null;
  }>(`/localities/${id}/listings?type=${type}&intent=${intent}`).catch(missing);
  if (!found) return null;
  return {
    heading: placeHeading(lang, type, intent, found.place),
    price: found.low === null ? undefined : priceRange(found.low, found.high!, lang, intent === "rent"),
  };
}

export const GET: APIRoute = async (visit) => {
  const query = visit.url.searchParams;
  const property = query.get("property");
  const place = query.get("place");
  const type = query.get("type") ?? "";
  const intent = query.get("intent") === "rent" ? "rent" : "sale";
  const words = (lang: Language): Promise<Words | null> | Words => {
    if (property !== null)
      return idAtEnd(property) === property ? ofProperty(property, lang, reader(visit, lang)) : Promise.resolve(null);
    if (place !== null) {
      const known = idAtEnd(place) === place && Object.hasOwn(PLACE_KINDS, type);
      return known ? ofPlace(place, type as Kind, intent, lang, reader(visit, lang)) : Promise.resolve(null);
    }
    return { heading: COPY[lang].title };
  };
  const both = await Promise.all(LANGUAGES.map(words)).catch(() => null);
  const later = (seconds: number) => new Response(null, { status: 503, headers: { "retry-after": String(seconds) } });
  if (!both) return later(600);
  if (both.some((found) => !found)) return new Response(null, { status: 404 });
  const made = kept(both as Words[]);
  if (!made) return later(60);
  return new Response(new Uint8Array(await made), {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600" },
  });
};

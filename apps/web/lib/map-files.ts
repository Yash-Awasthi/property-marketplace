import styles from "maplibre-gl/dist/maplibre-gl.css?url";
import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { EtagMismatch, FetchSource, PMTiles, type RangeResponse, type Source } from "pmtiles";
import { project, type Start } from "./map-supplier";

/** Everything our own map needs beside its program (own-map.ts), asked for at once and not one after the other. */
export interface Land {
  archive: PMTiles;
  worker: string;
  /** Gets the letters of the most common names. Ends when they are here, or cannot be had. */
  letters: () => Promise<unknown>;
}

const STORE = "map-1";
/** About ten megabytes. */
const MOST = 300;
/** A new map comes each month. Its first bytes name it, and pieces of the one before are then not used. */
const HEAD_MS = 86_400_000;

/**
 * The one large file of the map, of which a browser asks for small pieces. Pieces of a file cannot lie in the usual
 * memory of every browser, so those that were seen are kept here, and a place looked at before opens without the line.
 */
export class KeptSource implements Source {
  private readonly from: Source;
  /** Pieces on their way that nobody can call back, so that a second one who asks waits for the same. */
  private readonly coming = new Map<string, Promise<RangeResponse>>();
  constructor(address: string, from: Source = new FetchSource(address)) {
    this.from = from;
  }
  getKey = () => this.from.getKey();

  async getBytes(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    const piece = `${offset}-${length}-${etag}`;
    const coming = this.coming.get(piece);
    if (coming) {
      const shared = await coming.catch(() => undefined);
      // A copy, because the map hands what it gets to its worker, and it is then empty here.
      if (shared) return { ...shared, data: shared.data.slice(0) };
    }
    const asked = this.find(offset, length, signal, etag);
    if (!signal) {
      this.coming.set(piece, asked);
      const over = () => this.coming.delete(piece);
      asked.then(over, over);
    }
    return asked;
  }

  private async find(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    const store = await globalThis.caches?.open(STORE).catch(() => undefined);
    const name = (of: string) => `/kept-map/${encodeURIComponent(this.getKey())}/${of}/${offset}-${length}`;
    const place = name(etag ? encodeURIComponent(etag) : "head");
    const kept = await store?.match(place).catch(() => undefined);
    if (kept && (etag || Date.now() - Number(kept.headers.get("x-kept-at")) < HEAD_MS)) {
      return { data: await kept.arrayBuffer(), etag: kept.headers.get("etag") ?? undefined };
    }
    let answer: RangeResponse;
    try {
      answer = await this.from.getBytes(offset, length, signal, etag);
    } catch (problem) {
      // The file is another one now, so its first bytes are asked for anew.
      if (problem instanceof EtagMismatch) await globalThis.caches?.delete(STORE);
      throw problem;
    }
    if (store && answer.etag) void this.keep(store, place, answer).catch(() => {});
    return answer;
  }

  private async keep(store: Cache, place: string, { data, etag }: RangeResponse) {
    await store.put(place, new Response(data, { headers: { etag: etag!, "x-kept-at": String(Date.now()) } }));
    const all = await store.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - MOST)).map((old) => store.delete(old)));
  }
}

let dressed: Promise<unknown> | undefined;
/** The styles of the map come with the first map, because they would hold up every page that may show one. */
const dress = () =>
  new Promise((done) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: styles });
    link.onload = link.onerror = done;
    document.head.append(link);
  });

/** The map in this folder. While developing it may be a smaller one or none. */
async function archiveIn(folder: string): Promise<PMTiles | null> {
  for (const name of ["india", "chhattisgarh"]) {
    const address = `${folder}/${name}.pmtiles`;
    const archive = new PMTiles(new KeptSource(address));
    const there = await archive.getHeader().then(
      () => true,
      () => false,
    );
    if (there) return archive;
  }
  return null;
}

/** Measured in pixels. */
const TILE = 512;
/** The pieces of ground that a map of this size shows where it opens: depth, column and row. */
export function tilesAt({ center, zoom, width, height }: Start, deepest: number): [number, number, number][] {
  // The supplier counts zoom for tiles of 512 pixels, this site for tiles of 256.
  const depth = Math.min(Math.floor(zoom - 1), deepest);
  const [x, y] = project(center, depth + 1);
  const scale = 2 ** (zoom - 1 - depth);
  const [aside, above] = [width / 2 / scale, height / 2 / scale];
  const tiles: [number, number, number][] = [];
  for (let column = Math.floor((x - aside) / TILE); column <= Math.floor((x + aside) / TILE); column++) {
    for (let row = Math.floor((y - above) / TILE); row <= Math.floor((y + above) / TILE); row++) {
      tiles.push([depth, column, row]);
    }
  }
  return tiles;
}

/** Asks for the ground while the program of the map is still on its way. */
async function getGround(archive: PMTiles, start: Start) {
  const { maxZoom } = await archive.getHeader();
  for (const tile of tilesAt(start, maxZoom)) archive.getZxy(...tile).catch(() => {});
}
const FONTS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"];
let lettersComing: Promise<unknown> | undefined;

export async function openLand(folder: string, start?: Start): Promise<Land | null> {
  dressed ??= dress();
  // Both lie in the memory of the browser when the map asks for them.
  const early = (address: string) => fetch(address).then((reply) => reply.arrayBuffer());
  early(worker).catch(() => {});
  const letters = () => {
    lettersComing ??= Promise.allSettled(FONTS.map((font) => early(`${folder}/fonts/${encodeURI(font)}/0-255.pbf`)));
    return lettersComing;
  };
  const [archive] = await Promise.all([archiveIn(folder), dressed]);
  if (archive && start) getGround(archive, start).catch(() => {});
  return archive && { archive, worker, letters };
}

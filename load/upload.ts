import { createRequire } from "node:module";
import { type Ask, any, type People } from "./run.ts";

const sharp = createRequire(new URL("../apps/server/package.json", import.meta.url))("sharp");
const WAIT = 150_000;

/** Noise over a random colour: hard to pack, like a real photo, and never the same twice. */
const photo = (): Promise<Buffer> =>
  sharp({
    create: {
      width: 1600,
      height: 1200,
      channels: 3,
      background: { r: any([40, 90, 140, 190]), g: any([40, 90, 140, 190]), b: any([40, 90, 140, 190]) },
      noise: { type: "gaussian", mean: 128, sigma: 20 },
    },
  })
    .jpeg({ quality: 80 })
    .toBuffer();

/** A seller adds a photo to a draft and waits until the worker is done with it. */
export async function upload(ask: Ask, { sellers }: People): Promise<void> {
  const { token, offer } = any(sellers);
  const file = await photo();
  const begin = await ask("upload begin", "POST", `/v1/offers/${offer}/media`, {
    token,
    body: { kind: "photo", bytes: file.length },
  });
  if (begin.status !== 201) return;
  const { id } = JSON.parse(begin.body);
  const sent = await ask("upload send", "PATCH", `/v1/uploads/media/${id}`, {
    token,
    body: file,
    headers: { "upload-offset": "0" },
  });
  if (sent.status !== 200) return;
  await ask("upload complete", "POST", `/v1/uploads/media/${id}/complete`, { token });
  const begun = performance.now();
  while (performance.now() - begun < WAIT) {
    await new Promise((done) => setTimeout(done, 1000));
    const { body } = await ask("upload state", "GET", `/v1/uploads/media/${id}`, { token });
    if (body && JSON.parse(body).state !== "checking") break;
  }
  ask.took("photo ready", performance.now() - begun);
}

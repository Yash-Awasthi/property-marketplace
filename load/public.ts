import { type Ask, any, type People } from "./run.ts";

/** Someone who reads: the home page, a place or a property, mostly without an account. */
export async function read(ask: Ask, { properties, places, buyers }: People): Promise<void> {
  const chance = Math.random();
  const id = any(properties);
  const place = any(places).id;
  if (ask.web) {
    const language = Math.random() < 0.6 ? "hi" : "en";
    if (chance < 0.15) await ask("page home", "GET", `/${language}`);
    else if (chance < 0.3) await ask("page place", "GET", `/${language}/locality/${place}`);
    else await ask("page property", "GET", `/${language}/property/${id}`);
    return;
  }
  if (chance < 0.15) await ask("home", "GET", "/v1/home");
  else if (chance < 0.3) {
    await ask("place", "GET", `/v1/localities/${place}`);
    await ask("place prices", "GET", `/v1/localities/${place}/prices?intent=sale&type=flat`);
  } else {
    // One reader in ten is signed in, and those pages cannot come from a cache.
    const token = chance > 0.93 ? any(buyers).token : undefined;
    await ask("property", "GET", `/v1/properties/${id}`, { token });
    await ask("property history", "GET", `/v1/properties/${id}/history`, { token });
  }
}

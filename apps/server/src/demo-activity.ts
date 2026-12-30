import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import pg from "pg";
import sharp from "sharp";
import { DEMO_PEOPLE } from "./demo.ts";
import { drawing } from "./demo-drawings.ts";

type Who = keyof typeof DEMO_PEOPLE;
type Send = (method: string, path: string, body?: object | Buffer) => Promise<{ id: string; propertyId: string }>;

const DAY = 86_400_000;
/** A drawing that no other demonstration property has. */
const UNUSED = 90;

/**
 * What the demonstration people have done with each other: chats, visits, a review, a report and a listing that waits
 * for a reviewer. It goes through the running site, so it keeps every rule. Only once, and only in a copy that
 * nobody has used.
 */
export async function addActivity(ownerUrl: string, api: string, site: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const { rows: found } = await client.query(
      `select (select count(*)::int from account) = $1 and not exists (select 1 from conversation) as unused`,
      [Object.keys(DEMO_PEOPLE).length],
    );
    if (!found[0].unused) return;
    await answering(api);

    const [owner, broker, buyer] = [
      await signIn(api, site, "owner"),
      await signIn(api, site, "broker"),
      await signIn(api, site, "buyer"),
    ];
    const listing = async (who: Who, besides: string[] = []) => {
      const { rows } = await client.query(
        `select o.id, o.property_id as "propertyId" from offer o join account a on a.id = o.seller_id
           join property p on p.id = o.property_id and p.status = 'open'
         where a.display_name = $1 and o.intent = 'sale' and o.status = 'live' and o.property_id <> all($2::uuid[])
         order by o.published_at desc, o.id limit 1`,
        [DEMO_PEOPLE[who][1], besides],
      );
      if (!rows[0]) throw new Error(`the ${who} sells nothing`);
      return rows[0] as { id: string; propertyId: string };
    };
    const say = (body: string) => ({ id: randomUUID(), body });
    const inDays = (days: number) => ({ startsAt: new Date(Date.now() + days * DAY).toISOString() });
    const ofOwner = await listing("owner");
    const ofBroker = await listing("broker", [ofOwner.propertyId]);
    const ofBuilder = await listing("builder", [ofOwner.propertyId, ofBroker.propertyId]);

    // A visit that is agreed.
    const first = await buyer("POST", `/offers/${ofOwner.id}/conversations`, {
      message: say("Hello, is this still available? I would like to see it this week."),
    });
    await owner("POST", `/conversations/${first.id}/messages`, say("Yes, it is. Any morning suits me."));
    const agreed = await buyer("POST", `/conversations/${first.id}/visits`, inDays(2));
    await owner("POST", `/visits/${agreed.id}/confirm`);

    // A visit that took place, with its review. Nobody can agree on a visit in the past, so its time is moved.
    const second = await buyer("POST", `/offers/${ofBroker.id}/conversations`, {
      message: say("Good morning. Is the price open to an offer?"),
    });
    await broker("POST", `/conversations/${second.id}/messages`, say("A little. Please see it first."));
    const past = await buyer("POST", `/conversations/${second.id}/visits`, inDays(1));
    await broker("POST", `/visits/${past.id}/confirm`);
    await client.query("update visit set starts_at = now() - interval '1 day' where id = $1", [past.id]);
    await buyer("POST", `/visits/${past.id}/complete`);
    await broker("POST", `/visits/${past.id}/complete`);
    await buyer("POST", `/visits/${past.id}/review`, {
      rating: 4,
      body: "Came on time, showed every room and answered all my questions.",
    });

    // Not read yet.
    await buyer("POST", `/offers/${ofBuilder.id}/conversations`, {
      message: say("When will the homes be ready to move in?"),
    });

    for (const { propertyId } of [ofOwner, ofBroker, ofBuilder]) await buyer("PUT", `/me/saved/${propertyId}`);
    await buyer("POST", "/me/searches", {
      name: "Homes for sale up to 1 crore",
      filters: { intent: "sale", type: "home", maxPrice: "1000000000" },
      frequency: "daily",
    });
    await buyer("POST", "/complaints", {
      category: "wrong_details",
      subjectType: "offer",
      subjectId: ofBroker.id,
      description: "Demonstration report: the listing says two bathrooms, and I saw one.",
    });
    await waitingListing(client, owner);
    console.log("Demonstration chats, visits, a report and a listing to review added.");
  } catch (error) {
    // The site is complete without it.
    console.error("Demonstration activity was not added:", (error as Error).message);
  } finally {
    await client.end();
  }
}

/** A home whose title and photos wait for a reviewer. */
async function waitingListing(client: pg.Client, owner: Send) {
  const { rows: places } = await client.query(
    "select id, latitude, longitude from locality where name_en = 'Shankar Nagar' limit 1",
  );
  const { id: localityId, latitude, longitude } = places[0];
  const made = await owner("POST", "/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: {
      type: "home",
      localityId,
      latitude: latitude + 0.006,
      longitude: longitude + 0.006,
      typedAddress: "Demonstration house, Lane 9, Shankar Nagar, Raipur",
      pinCode: "492007",
      locationFrom: "map",
      area: { value: 1650, unit: "sqft" },
      bedrooms: 3,
      identity: { house: "DEMO-9", street: "Lane 9" },
    },
    terms: {
      pricePaise: 72_00_000_00,
      tribalLand: "no",
      ownership: { allAgree: "yes", ownerDied: "no", loan: "no", courtCase: "no" },
      description: "Demonstration only. Waits for a reviewer.",
    },
  });
  const upload = async (table: "media" | "document", id: string, file: Buffer) => {
    await owner("PATCH", `/uploads/${table}/${id}`, file);
    await owner("POST", `/uploads/${table}/${id}/complete`);
  };
  for (let view = 0; view < 5; view++) {
    const file = await sharp(drawing(UNUSED, view, "home"))
      .jpeg()
      .toBuffer();
    const photo = await owner("POST", `/offers/${made.id}/media`, { kind: "photo", bytes: file.length });
    await upload("media", photo.id, file);
  }
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754"><rect width="100%" height="100%" fill="#fff"/>
    <text x="120" y="240" font-size="56" font-family="sans-serif">Demonstration paper</text>
    <text x="120" y="330" font-size="34" font-family="sans-serif">This is not a real title deed.</text></svg>`;
  const deed = await sharp(Buffer.from(page)).jpeg().toBuffer();
  const paper = await owner("POST", "/documents", { kind: "title", bytes: deed.length });
  await upload("document", paper.id, deed);
  await processed(client, made.id, paper.id);
  await owner("POST", `/offers/${made.id}/authority`, { kind: "title", documentId: paper.id });
  await owner("POST", `/offers/${made.id}/submit`);
}

/** The worker looks at every file before it can be used. */
async function processed(client: pg.Client, offerId: string, documentId: string) {
  for (let tries = 0; tries < 120; tries++) {
    const { rows } = await client.query(
      `select not exists (select 1 from media where offer_id = $1 and state <> 'ready')
         and exists (select 1 from document where id = $2 and state = 'ready') as done`,
      [offerId, documentId],
    );
    if (rows[0].done) return;
    await pause(500);
  }
  throw new Error("the files were not processed within a minute");
}

async function answering(api: string) {
  for (let tries = 0; tries < 120; tries++) {
    const answer = await fetch(`${api}/health/ready`).catch(() => null);
    if (answer?.ok) return;
    await pause(500);
  }
  throw new Error("the server did not answer within a minute");
}

async function signIn(api: string, site: string, who: Who): Promise<Send> {
  const contact = DEMO_PEOPLE[who][0];
  let cookie = "";
  const send: Send = async (method, path, body) => {
    const file = Buffer.isBuffer(body);
    const answer = await fetch(`${api}/v1${path}`, {
      method,
      headers: {
        origin: site,
        cookie,
        "idempotency-key": randomUUID(),
        ...(body && { "content-type": file ? "application/octet-stream" : "application/json" }),
        ...(file && { "upload-offset": "0" }),
      },
      ...(body && { body: file ? new Uint8Array(body) : JSON.stringify(body) }),
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${method} ${path} said ${answer.status} ${text.slice(0, 200)}`);
    const set = answer.headers.getSetCookie().map((value) => value.split(";")[0]);
    if (set.length) cookie = set.join("; ");
    return text ? JSON.parse(text) : null;
  };
  await send("POST", "/auth/codes", { contact });
  const last = await fetch(`${api}/v1/dev/last-text?to=${encodeURIComponent(contact)}`);
  const { text } = (await last.json()) as { text: string };
  await send("POST", "/auth/sessions", { contact, code: text.slice(0, 6) });
  return send;
}

# Architecture

How the programs, the data and the outside services fit together. Settings are in [configuration.md](../operations/configuration.md), and daily work in [running.md](../operations/running.md).

## Goals, in order

1. Never lose or corrupt a confirmed action.
2. Protect users and their data, and meet Indian law.
3. Stay available when a part fails.
4. Be fast on a mid-range phone with a slow connection.
5. Stay simple enough for a small team to run.
6. Move between hosting providers, and run on a developer's machine, without code changes.

Every part is expected to fail. The design keeps confirmed data, limits what each failure affects, and recovers by itself.

## Overview

```mermaid
flowchart TB
  U[Browser: Hindi and English] --> E[CDN and web firewall]
  E --> W[Website: Astro, no database access]
  E --> A[API and live connections]
  U <-->|Encrypted audio and video, through a relay| L[Call relay]
  U -->|Direct resumable upload| Q[(Quarantine files)]
  W --> A
  A --> B[Connection pool]
  K[Workers: matching, alerts, deadlines] --> B
  M[Media worker: own process and limits] --> B
  B --> P[(PostgreSQL primary)]
  P -->|Synchronous copy| S[(Standby in another zone)]
  P -->|Copy| N[(Read copies: search and reports)]
  A --> N
  Q --> M
  M --> F[(Public media)]
  A --> D[(Private documents, encrypted)]
  K --> X[Identity, SMS, email, maps, land records, payments, telephony]
  P -->|Encrypted backups| G[(Recovery region in India)]
  F -->|Copy| G
  D -->|Encrypted copy| G
```

| Program | Copies in production | Why it is separate |
| --- | --- | --- |
| Website | At least 2, in different zones | Faces the public and holds no secrets |
| API | At least 2 | Main business rules, and the live connections |
| Workers | At least 2 | Slow work never delays a visitor |
| Media worker | At least 1, grows with uploads | A huge file cannot hold up messages. It has its own process and limits on memory |
| Call relay | At least 2 | Calls continue if one server fails |

API and workers are built from one codebase with strict modules. They share one database, which keeps rules such as "one property, many sellers" exact. The audit and the security log are split by month. Other tables stay whole.

## Technology

| Part | Choice | Why |
| --- | --- | --- |
| Language | TypeScript 7.0, strict mode | One language for browser and server, shared types and a large hiring pool |
| Runtime | Node.js 26 LTS | Runs TypeScript without a build step |
| Website | Astro 7.5, React 19.3.1 or later, plain CSS Modules | Server-rendered pages that search engines can read. Only the parts that need it run in the browser |
| API, realtime and workers | Fastify 5, run by Node.js directly from TypeScript | Small, fast and without a build step. Each area is one plugin |
| Validation | Zod 4 | The same rules in browser and server |
| Database | PostgreSQL 18, with only the standard pg_trgm extension | Works on nearly every host. Its built-in shapes handle map search and overlapping plots |
| Database access | Kysely with plain SQL migrations | Typed queries while keeping full control of SQL |
| Background jobs | pg-boss 12 | A job is saved in the same transaction as the change that caused it |
| Cache, limits and live fan-out | PostgreSQL: a limits table and its built-in notifications | One store fewer to run and to fail. Add Valkey only when a measurement asks for it |
| Database connections | PgBouncer or the host's own pool | Keeps many servers from exhausting the database |
| Chat | WebSocket, with messages stored in PostgreSQL | Reliable delivery without another database |
| Voice and video calls | WebRTC between the two browsers, introduced by the API | Nothing to run for one-to-one calls except a relay. LiveKit fits if group calls are wanted |
| Payments | Licensed payment company, hosted page | Card details never touch our servers |
| Files | One small file module. A folder on one machine, or any S3-compatible store with a public and a private bucket | Moves by copying files (`manage move-files`) |
| Map | Our own from OpenStreetMap, drawn by MapLibre. Mappls or Google can take its place, behind `apps/web/lib/map-supplier.ts` | No price for each view ([how to switch it on](../operations/configuration.md#map)) |
| 360, 3D models and 3D scans | Our own small WebGL 360 viewer, and model-viewer 4 for GLB models | Loaded only when opened. Models packed with Draco, Meshopt or KTX2 are refused at upload, because their unpackers come from other websites |
| Media processing | sharp for images, FFmpeg for videos in 720p and 480p, and tesseract.js to find phone numbers in pictures, in the worker | Free, and separate from the site |
| Malware scan | The worker asks our own ClamAV service. A file waits when it does not answer | Free |
| Packaging | Node.js runs the source under systemd, or in two container images ([deploy/containers](../../deploy/containers/README.md)). Development uses an embedded PostgreSQL | The same programs and settings everywhere |
| Infrastructure | Plain files in `deploy/` and one release script | Can be read and tried by one person |
| Tests | Vitest 5, run by Vite+, and Playwright 1.66 with accessibility checks | Unit, API, crash and browser tests |

The website does not resize images. Images are prepared by the workers, which removes work and one source of recent security flaws.

## Code layout

```text
apps/
  web/                 website: pages in src/pages/, what they show in app/, shared parts in components/ and lib/
    e2e/               browser tests against the whole running system
  server/              one codebase, two programs
    src/api.ts         requests and live connections
    src/worker.ts      checks, media, notices and deadlines
    src/modules/       identity, passkeys, places, offers, properties, media, search,
                       conversations, live-socket, trust, staff, duties, commerce
    src/manage.ts      migrations, keys, backups and the first administrator
    test/              tests against a real PostgreSQL, including a crash test
database/              SQL migrations and rule tests
load/                  scripts that fill a database and measure the speed
deploy/                files for the servers, release and way back
docs/
```

Each module file holds the requests of one area. Rules used by several areas, such as publishing, matching and merging, each have one file in `src/`, so a rule exists in one place only.

## Data storage

The database must be created with a UTF-8 locale. With the plain C locale PostgreSQL ignores Hindi letters in spelling search, so a migration refuses to run on it.

| Store | Holds | Protection |
| --- | --- | --- |
| PostgreSQL | Accounts, properties, offers, chat, visits, consent, payments, audit | Synchronous standby in another zone, recovery to any minute in the last 35 days, encrypted backups in the recovery region |
| Read copies | Same data, slightly behind | May be used for search and reports only. Permissions, blocks, frozen properties, prices on a property page and page rebuilds always read the primary |
| Files: incoming | New uploads, not public | Moved or removed after their check. A daily sweep removes what no row names |
| Files: media | Approved photos, tours and models | In the public bucket, and in every backup |
| Files: documents | Ownership papers and files of chats | Encrypted with a key of their own, no public route, links that last 5 minutes, shown page by page with the reader's name, every view recorded |
| Log files | Daily copies of security and audit records | Kept for one year in a separate folder. Storage that refuses changes is the host's part |

### Rules enforced by the database itself

Application bugs cannot break these:

| Rule | How |
| --- | --- |
| One property per real identity | Unique identity key. A property may hold several, such as khasra and ULPIN |
| One open offer per seller, property and sale or rent | Partial unique index |
| No live offer without price and checked authority | Check constraint |
| No property without coordinates and address | Required columns and range checks |
| Price, status, address and pin history is complete | Written by the database itself. The application cannot change or delete it |
| Private rows | Row rules on every table that is not public. The server says with each query for whom it asks, and gets only what that person may see. Program work names itself |

The server handles two more cases with help from the database: a version number refuses a save based on old data, and a request key makes a repeated request return its first result.

Village, tehsil and district are stored as official codes, not typed text. Text cleaning alone is unsafe in Hindi: removing symbols can also remove vowel signs and make two different villages look the same. Typed spellings are kept as aliases for search.

## How the main actions stay safe

**Submitting a listing.** The browser saves a draft as the seller types. On submit, one transaction locks the identity key, finds or creates the property, saves the offer and price, and queues the checks. Either everything is saved or nothing is.

**Uploading media.** Files go from the browser to storage in parts, so a dropped connection resumes. Nothing is public until type, size, malware, location data and copied photos are checked. Unsuitable content is not looked for: a picture or video is public after the other checks, and a report takes it back. With `pictureCheck` on, a model looks first, and a file that cannot be judged waits for a person. 3D files and new tour addresses always wait for a person. The work is done in its own process, apart from messages. That process uses the same database login and file keys as the other worker.

**Sending a message.** The browser gives each message its own identifier. The server saves it before showing "sent". After a disconnection the browser asks for everything since the last message it received. Repeats are ignored.

**Calling.** The API issues a short-lived pass for one call after checking consent and blocks. Phone numbers never reach either browser. If calls fail, chat and scheduling still work.

**Outside services.** Every call has a time limit and limited retries with growing delays. The work waits in the queue.

## When something fails

| Failure | User sees | System does |
| --- | --- | --- |
| One website or API server crashes | Nothing, or a brief chat reconnection | The edge sends requests to the other server, and systemd starts the program again |
| Database main server fails | Saving pauses for up to 2 minutes. Cached pages still open | Switches to the copy in the second zone. The browser retries with the same request key |
| Live notifications are cut | Brief chat reconnection | Browsers connect again and ask for everything they missed |
| Read copy fails or falls behind | Nothing | Reads move to another copy or the primary |
| Payment company fails | Payment shows as pending | Never marks a payment as made without confirmation. Checks again and reconciles daily |
| Worker crashes | Processing takes longer | Unfinished job returns to the queue |
| One job fails repeatedly | A clear status on that item | Moves to a failed list and alerts staff |
| SMS provider fails | A code goes by WhatsApp first, if that is set up, and email is offered for signing in | A notice is tried up to five times. The person on call is told |
| No reviewer is there | "Checking" stays | The case waits with its deadline. Nobody is marked as checked |
| Map provider fails | List, address and centre still show | Nothing to do |
| Video service fails | Photos show instead | Retries later. The original is safe |
| Traffic surge | Search and property pages stay first | Limits for each address, cached pages, and the media worker with low priority. More servers are added by hand |
| Bad release | Nothing | One server is released after the other, each tried before it gets visitors. `roll-back.sh` returns to the release before |
| Mistaken deletion or corrupted data | Affected items restored | Point-in-time recovery to a separate database, then selective repair |
| Main hosting region lost | Outage, then restored service | Rebuild in a second Indian region from code and backups |
| Hosting account compromised | Outage | Restore from the copy held by another supplier or in another account |

## Speed

| Measure | Target |
| --- | --- |
| Main content visible, 75th percentile on mobile | Under 2.5 seconds |
| Response to a tap, 75th percentile | Under 200 ms |
| Server response, 95th percentile | 300 ms, and 500 ms for search |

`load/run.ts` compares a filled database with these ([load](../../load/README.md)).

### On the server

- Pages are rendered on the server. The website keeps the answers it asks the API for five minutes and a whole property page for ten seconds. A price or status change clears them at once.
- Private pages and exact unit numbers are never cached publicly.
- Images are resized and served as WebP, with space reserved so the page does not jump. The picture of an advert is kept in four sizes, one of them tall for phones. An advert from before has one, which still works.
- The last step of every page is `apps/web/lib/send-page.ts`. It writes the styles into the page, names the scripts it needs at its end, and packs it with Brotli. Scripts and styles are packed once, by the build.
- A page of the account or the control panel arrives with its answers in it. The server draws the section once to learn what it asks for, asks the API next door, and gives up after 0.8 seconds, when the browser asks by itself (`lib/answers-for.ts`).
- Colonies and sectors have no official list for India. The seller chooses a city or locality, sets the pin and types the name freely. Every five minutes `src/clock/areas.ts` makes an area of three sellers who use one name within 2 km of each other. Its middle and size come from the pins. The keys of a property are made with the nearest official place, so a new or joined area never changes them.
- Search reads one prepared row for each public property (`search_row`), with indexes for place, map, price and words.
- The areas of adverts and the pins of listings are also kept as H3 cells, made in the server with `h3-js`, so "which adverts cover this pin" is one look in an index. The exact distance is checked afterwards. Cells group things and never stand for a distance. A hidden pin is never turned into a cell that others can see.
- **Copies for reading.** With `READ_DATABASE_URL` set, public pages read from a copy. A copy more than 5 seconds behind is not read, and one that is away is replaced by the main database within the same request. Whoever changed something reads from the main database for 20 seconds. The website is told of a change only when the copies have it.
- **Tables by month.** The audit and the security log are split. Messages are not, because the database could then no longer refuse a message that is sent twice.
- Never count or read all media, offers or places while somebody waits. Keep a running count.
- A closed offer needs an index too.
- Ask for the sound of a word only, not for the word and its sound. The database guessed twice as many rows and read the whole table.
- Tasks that read whole tables need their own time limit (120 s) and a place in a queue.

### In the browser

The most JavaScript a first visit may load, in kB after gzip. `apps/web/e2e/page-size.spec.ts` fails above it.

| Home | Search | Property | Legal text | Sign in | List a property |
| --- | --- | --- | --- | --- | --- |
| 15 | 15 | 15 | 8 | 96 | 116 |

React is about 65 of that and loads only where something needs it.

- `apps/web/src/wanted.ts` is the way a part waits (`client:wanted`). It loads at the first sign of use, and `src/early.ts` does the first tap again once it runs.
- Parts that only show something have no React: `src/home.ts`, `src/search.ts` and `src/property.ts`.
- Our own lists, calendars, tips and video controls (`apps/web/src/own`) load when somebody reaches for one. Only the part that listens, about 1.5, is on every page.
- The sections far down the home page are laid out when somebody comes near them (`content-visibility`).
- Past 200% or below 50% zoom the page scales itself back (`src/zoom.ts`, `lib/scale.ts`), so it looks as at the limit. The part that does it loads only then.
- The next page is fetched early by rules the browser reads from `/next-page.json`: a property, place, project, guide or legal text when the pointer rests on its link, a search only when its link is pressed.
- A large part further down, such as the map of a property, is fetched once the reader scrolls (`src/next-page.ts`), about 435 kB with its program. With data saver or on 2G it waits until it is near.
- A whole property page is kept for ten seconds (`apps/web/lib/kept-pages.ts`), so one that many people open at once is made once. A change of the property removes its page at once. The page holds nothing about the reader. `PAGE_KEEP_SECONDS=0` or the switch `publicPages` turns it off.

### What a browser keeps

| What | Where | For how long |
| --- | --- | --- |
| Public pages, 40 at most | Service worker (`public/sw.js`) | 3 minutes. An older one is asked about again, and is not sent when it is the same |
| Answers of the account and the control panel | Memory of the open page (`lib/kept-answers.ts`) | 3 minutes. Shown at once and asked for again behind it when older than 10 seconds |
| For the header: the number of new notices, a restriction | Storage of the tab (`lib/who.ts`) | 3 minutes, and never past signing out |
| Styles | Service worker | Until a new build. The worker names them in `x-styles`, and the page then leaves them out |
| Light or black (lib/theme.ts) | Storage of the device | Until it is changed in the settings. A script in the head of every page sets it before the first paint, and the policy names its hash |
| Pieces of our own map, 300 at most | Cache Storage (`lib/map-files.ts`) | Until the map of the next month |

- Any change that a person makes empties the pages and the answers. So does signing out.
- No page and no other answer of an account is written to the device by this. These pages stay `no-store`.
- A property kept for more than 15 seconds is checked while it is read. When its price or status is another one, the page says so and offers the new one.
- Between two pages the shape of the next one is shown (`src/meanwhile.ts`), and pulsing shapes stand where something is still on its way (`components/bones.tsx`).
- After the first touch, key or scroll, links that a reader touches or looks at are fetched early (`src/next-page.ts`): up to four, two on 3G and none on 2G or with data saver.
- On a weak phone our own map draws fewer points and does not fade (`lib/own-map.ts`). Its pins stand as soon as it can move. Streets and names follow.
- The window with adverts opens when its picture is there, or after 8 seconds. The next picture is fetched three seconds before its turn.
- A page closes its live connection when it is left, so that the browser can keep it whole for the way back (`lib/live.ts`).

## What the reader has set

- Letters follow the size chosen for the whole phone. Pages hold at twice the usual size on a screen of 360 pixels (`apps/web/e2e/own-device.spec.ts`).
- With more contrast asked for, lines and small words get darker and the glass goes. In the colours of the system, lines show buttons and what is chosen (`app/globals.css`, `app/controls.css`).
- A phone that reads codes out of messages fills them in, if the SMS names the site (`SMS_CODE_LINE`).
- The icon of the installed site shows the number of new notices.

## Security

### Access

- Users sign in with a one-time code or a passkey. Codes expire in 5 minutes, allow 5 attempts and are limited by number, device and network to stop SMS abuse.
- Where a passkey was used before, the sign-in field offers it among its suggestions. When one was removed here, the password manager is told and stops offering it (`apps/web/lib/passkey.ts`).
- Sessions are random values in secure cookies, stored as hashes and revocable from the account page.
- Staff need a passkey: staff requests are refused in any session that was started with a code. Access follows the role, is granted for a limited time for private documents, and is logged.
- Every request checks ownership on the server. Tests cover each role against each action.
- The database applies row rules to every table that is not public, so a missed check in the API still shows nothing. The person is named inside each transaction, which works with a shared connection pool.

- Another site can show our pictures and lead to our pages. It gets no answer of the API, no script and no hold of our window (`apps/server/src/http.ts`, `apps/web/start.mjs`, `deploy/Caddyfile`).

### Data

- TLS 1.3 where supported, 1.2 at minimum. Private papers and backups are encrypted by our programs. The disks of the database and of the file store must be encrypted by the host.
- Phone numbers, email addresses and nominees are also encrypted field by field, with keys held outside the database.
- Aadhaar numbers are never stored. We keep the provider's result, reference, method and date.
- Secrets can lie in the protected store of systemd, or in a file only root can read. None are in code. Each encrypted value names its key, so old keys open old values until `manage rotate` has written them again.
- The API's database role cannot read contacts or their hashes. Database functions return only a match for a known hash, or the signed-in person's own contact.

### Code and suppliers

- A page runs only our own scripts, and those written into it only when their hash was named at the build (`apps/web/src/middleware.ts`). Browsers report what they refused, without personal data.
- The website program has no database password, storage keys or supplier secrets. React stays at 19.3.1 or later, because earlier server packages have a critical flaw.
- Critical security updates are applied within 48 hours, others within 14 days.
- Install scripts are blocked but for two, both for Linux, versions are locked, and builds hold no production secrets.
- Packages are checked for known flaws and the history for secrets by the workflow (`.github/workflows/check.yml`). It runs for each pull request and on `main`. The tests run in parts side by side, which `scripts/part.mjs` makes about equal by the times in `scripts/test-times.json`. `done` is the one check to require before a merge.

### Main threats

| Threat | Control |
| --- | --- |
| Impersonated owner | Identity check, ownership evidence, staff review and live video for risky land, freeze on competing claims |
| Fake or copied listing | Identity key, photo matching, review queue |
| Copying of listings and contact data by bots | Rate limits, firewall, no phone numbers in pages |
| Account takeover | Device alerts, passkeys, fresh check before sensitive changes |
| Fraud in chat | Payment and link warnings, one-step report, limits for new accounts |
| Harmful upload | Quarantine, isolated processing, safe file types |
| Dishonest staff | Least access, view log, two people for merges and bans |
| Overload attack | CDN, firewall and per-action limits |

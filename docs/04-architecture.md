# Technical architecture

Describes the whole product as it runs in production. Section 17 says what is built today and what waits for hosting, a supplier or a lawyer. The same programs run on one machine for development. Implements [03-requirements.md](03-requirements.md). Prices are estimates of December 2026.

## 1. Goals, in order

1. Never lose or corrupt a confirmed action.
2. Protect users and their data, and meet Indian law.
3. Stay available when a part fails.
4. Be fast on a mid-range phone with a slow connection.
5. Stay simple enough for a small team to run.
6. Move between hosting providers, and run on a developer's machine, without code changes.

No system never crashes. This design assumes every part will fail, keeps confirmed data, limits what each failure affects, and recovers automatically.

### Service targets

| Measure                                                   | Target                                              |
| --------------------------------------------------------- | --------------------------------------------------- |
| Availability of search, property pages and chat           | 99.9% a month, about 43 minutes of allowed downtime |
| Confirmed data lost if a server or data centre zone fails | None                                                |
| Recovery from a zone failure                              | Under 2 minutes, automatic                          |
| Data lost if the whole hosting region fails               | At most 5 minutes                                   |
| Recovery in a second Indian region                        | Under 4 hours, started by a person                  |
| Main content visible, 75th percentile on mobile           | Under 2.5 seconds                                   |
| Response to a tap, 75th percentile                        | Under 200 ms                                        |
| Server response, 95th percentile                          | 300 ms for normal requests, 500 ms for search       |

These are targets until load and recovery tests on real hosting prove them. [18-speed.md](18-speed.md) has what was measured so far.

## 2. Overview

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

| Program       | Copies in production           | Why it is separate                                 |
| ------------- | ------------------------------ | -------------------------------------------------- |
| Website       | At least 2, in different zones | Faces the public and holds no secrets              |
| API           | At least 2                     | Main business rules, and the live connections      |
| Workers       | At least 2                     | Slow work never delays a visitor                   |
| Media worker | At least 1, grows with uploads | A huge file cannot hold up messages. It has its own process and limits on memory |
| Call relay    | At least 2                     | Calls continue if one server fails                 |

API and workers are built from one codebase with strict modules. They share one database, which keeps rules such as "one property, many sellers" exact. Tables are not partitioned until size makes it useful.

## 3. Technology

| Part                           | Choice                                                                                                  | Why                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language | TypeScript 7.0, strict mode | One language for browser and server, shared types and a large hiring pool |
| Runtime                        | Node.js 26 LTS                                                                                          | [Security support to April 2029](https://endoflife.date/nodejs)                                                                                      |
| Website | Astro 7.5, React 19.3.1 or later, plain CSS Modules | Server-rendered pages that search engines can read. Only the parts that need it run in the browser, so a public page sends under 10 kB of JavaScript to a visitor ([18-speed.md](18-speed.md)) |
| API, realtime and workers | Fastify 5, run by Node.js directly from TypeScript | Small, fast and without a build step. Each area is one plugin |
| Validation                     | Zod 4                                                                                                   | The same rules in browser and server                                                                                                                 |
| Database                       | PostgreSQL 18, with only the standard pg_trgm extension                                                 | Works on nearly every host. Its built-in shapes handle map search and overlapping plots                                                              |
| Database access                | Kysely with plain SQL migrations                                                                        | Typed queries while keeping full control of SQL                                                                                                      |
| Background jobs                | pg-boss 12                                                                                              | A job is saved in the same transaction as the change that caused it                                                                                  |
| Cache, limits and live fan-out | PostgreSQL: a limits table and its built-in notifications | One store fewer to run and to fail. Add Valkey only when a measurement asks for it |
| Database connections           | PgBouncer or the host's own pool                                                                        | Keeps many servers from exhausting the database                                                                                                      |
| Chat                           | WebSocket, with messages stored in PostgreSQL                                                           | Reliable delivery without another database                                                                                                           |
| Voice and video calls | WebRTC between the two browsers, introduced by the API | Nothing to run for one-to-one calls except a relay. LiveKit fits if group calls are wanted |
| Masked calls and recording     | Licensed Indian telephony provider                                                                      | Needed to reach ordinary phones. Recording needs agreement from both sides                                                                           |
| Payments                       | Licensed payment company, hosted page                                                                   | Card details never touch our servers                                                                                                                 |
| Files | One small file module. A folder on one machine, or any S3-compatible store with a public and a private bucket | Moves by copying files (`manage move-files`) |
| Map | Mappls Web Maps or Google Maps, behind `apps/web/lib/map-supplier.ts` | Shows the official border. On with `MAP_SUPPLIER` and `MAP_KEY`; without them the pages show lists only |
| Address search                 | Our own locality list first, then a paid provider when funded                                           | The public Nominatim service reportedly forbids search-as-you-type                                                                                   |
| 360, 3D models and 3D scans | Our own small WebGL 360 viewer, and model-viewer 4 for GLB models | Loaded only when opened |
| Media processing | sharp for images and tesseract.js to find phone numbers in pictures, in the worker | Free, and separate from the site |
| Malware scan | The worker asks our own ClamAV service. A file waits when it does not answer | Free |
| Packaging | Node.js runs the source under systemd. No image to build. Development uses an embedded PostgreSQL | The same programs and settings everywhere |
| Production hosting | Two application servers and two database servers in two zones of one Indian region, a copy in a second one. [deploy/servers](../deploy/servers/README.md) describes them. The supplier is not chosen | No feature depends on one supplier |
| Infrastructure | Plain files in `deploy/` and one release script | Can be read and tried by one person |
| Tests | Vitest 5, run by Vite+, and Playwright 1.66 with accessibility checks | Unit, API, crash and browser tests |

### India's border on maps

Ordinary OpenStreetMap tiles do not show India's border as the government does. [A guide from a map vendor](https://maps.guru/blog/india-map-boundary-compliance) says a wrong border can be an offence under the Criminal Law (Amendment) Act 1961. So the map comes from an Indian supplier that shows the official border, and without its key the pages show lists only. The pictures of the border at each zoom level are still missing, because they need that key. The lawyer confirms them before launch.

### Replaceable suppliers

Each outside service sits behind one small interface, with a free version for development:

| Service             | Development version                         | Production version                            |
| ------------------- | ------------------------------------------- | --------------------------------------------- |
| SMS and email codes | Shown in a local inbox, never in production | Registered SMS sender and email service       |
| Identity check      | Manual staff review of a test document      | Licensed identity provider                    |
| Address lookup | Locality list and map pin | The same list with official codes |
| Calls | Direct connection between browsers, or our relay with passwords that last 10 minutes and are renewed during a call | A server to run the relay |
| Video | MP4 and MOV as uploaded | The same, or smaller copies by FFmpeg or a video service |
| File storage | A folder | An S3-compatible store in India |
| Payments            | The payment company's test mode             | Licensed payment company                      |
| Masked calls | None | Licensed telephony provider |
| Land records | Staff enter a record with its source and date | A provider, after checking its terms |

Production refuses to start with a development key, password or inbox, or without a sender, scanner or backup folder (`env.ts`).

### Choices we rejected

| Option                                             | Reason                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL 19                                      | Released in November 2026, so host support is still thin. For example, Amazon RDS offers it only as a [preview](https://aws.amazon.com/about-aws/whats-new/2026/11/postgresql-19-amazon-rds-database-preview-environment/)                                      |
| PostGIS                                            | PostgreSQL's built-in shapes passed the overlap and map tests. Map code sits in one module, so PostGIS can be added if accuracy requires it                                                                                                                     |
| Supplier-only cloud functions, queues or databases | They make moving away slow and costly                                                                                                                                                                                                                           |
| Separate microservices                             | More failure points and more to run, with no benefit at this size                                                                                                                                                                                               |
| Kubernetes                                         | Too much upkeep for this team size. The images for it are in `deploy/containers`, and it is planned for a later size in [the future plans](future-plans.md)                                                                                                                                                                                                                              |
| MongoDB or another document database               | Duplicate prevention and offers depend on strict relations and constraints                                                                                                                                                                                      |
| Go or Rust for everything                          | Faster in raw computing, but waiting on the database and network dominates here. Use either later for one measured bottleneck                                                                                                                                   |
| Separate search engine                             | Measured, not assumed: PostgreSQL answered 95% of map and price searches within 19 ms, with 300,000 properties and 20 people searching at once on a laptop. A second store would add delay and mismatch. Revisit if text search or national scale misses 500 ms |

## 4. Data storage

The database must be created with a UTF-8 locale. With the plain C locale PostgreSQL ignores Hindi letters in spelling search, so a migration refuses to run on it.

| Store             | Holds                                                                | Protection                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL        | Accounts, properties, offers, chat, visits, consent, payments, audit | Synchronous standby in another zone, recovery to any minute in the last 35 days, encrypted backups in the recovery region                            |
| Read copies       | Same data, slightly behind                                           | May be used for search and reports only. Permissions, blocks, frozen properties, prices on a property page and page rebuilds always read the primary |
| Files: incoming | New uploads, not public | Moved or removed after their check. A daily sweep removes what no row names |
| Files: media | Approved photos, tours and models | In the public bucket, and in every backup |
| Files: documents | Ownership papers and files of chats | Encrypted with a key of their own, no public route, links that last 5 minutes, shown page by page with the reader's name, every view recorded |
| Log files | Daily copies of security and audit records | Kept for one year in a separate folder. Storage that refuses changes is the host's part |

The schema is in [001_core.sql](../database/001_core.sql), [002_full_product.sql](../database/002_full_product.sql), [003_access.sql](../database/003_access.sql) and the numbered files after them, and is explained in [06-data-model.md](06-data-model.md).

### Core tables

```mermaid
erDiagram
  ACCOUNT ||--o{ CONSENT : gives
  ACCOUNT ||--o{ VERIFICATION : has
  ACCOUNT ||--o{ OFFER : makes
  PROPERTY ||--|{ PROPERTY_IDENTITY : "is known by"
  PROPERTY ||--o{ OFFER : receives
  PROPERTY ||--o{ PROPERTY_CHANGE : records
  OFFER ||--o{ AUTHORITY : "supported by"
  OFFER ||--o{ PRICE_HISTORY : records
  OFFER ||--o{ MEDIA : shows
  OFFER ||--o{ CONVERSATION : starts
  CONVERSATION ||--o{ MESSAGE : contains
  CONVERSATION ||--o{ VISIT : arranges
  CONVERSATION ||--o{ CALL : logs
  STATE_RULE_SET ||--o{ OFFER : governs
```

The data model lists every table.

### Rules enforced by the database itself

Application bugs cannot break these:

| Rule                                                 | How                                                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| One property per real identity                       | Unique identity key. A property may hold several, such as khasra and ULPIN                                         |
| One open offer per seller, property and sale or rent | Partial unique index                                                                                               |
| No live offer without price and checked authority    | Check constraint                                                                                                   |
| No property without coordinates and address          | Required columns and range checks                                                                                  |
| Price, status, address and pin history is complete   | Written by the database itself. The application cannot change or delete it                                         |
| Private rows | Row rules on every table that is not public. The server says with each query for whom it asks, and gets only what that person may see. Program work names itself |

The server handles two more cases with help from the database: a version number refuses a save based on old data, and a request key makes a repeated request return its first result.

Village, tehsil and district are stored as official codes, not typed text. Text cleaning alone is unsafe in Hindi: removing symbols can also remove vowel signs and make two different villages look the same. Typed spellings are kept as aliases for search.

### Test already run

The duplicate and crash design was tried on PostgreSQL 18 in a temporary local container. Sixteen clients submitted offers for 9,000 plots in random order, using repeated plots and sellers. The database process was killed without warning during the load.

| Check                                                      | Result                               |
| ---------------------------------------------------------- | ------------------------------------ |
| Writes confirmed to clients before the crash               | 80,443                               |
| Confirmed writes lost                                      | 0                                    |
| Properties and unique identities                           | 9,000 and 9,000                      |
| Repeated open offers                                       | 0                                    |
| Offers, price records and queued jobs                      | 79,595 each, so none were half-saved |
| Restart time on the test machine                           | About 1 second                       |
| Live offer without authority, property without coordinates | Both refused                         |

This proves the transaction design, not production speed or a failure of the storage itself. Likely-match scoring was not part of it. Boundary overlap is covered by the schema tests in the data model.

## 5. How the main actions stay safe

**Submitting a listing.** The browser saves a draft as the seller types. On submit, one transaction locks the identity key, finds or creates the property, saves the offer and price, and queues the checks. Either everything is saved or nothing is.

**Uploading media.** Files go from the browser to storage in parts, so a dropped connection resumes. Nothing is public until type, size, malware, location data and copied photos are checked. Unsuitable content is not looked for: a picture or video is public after the other checks, and a report takes it back. With `pictureCheck` on, a model looks first, and a file that cannot be judged waits for a person. 3D files and new tour addresses always wait for a person. The work is done in its own process, apart from messages. That process uses the same database login and file keys as the other worker.

**Sending a message.** The browser gives each message its own identifier. The server saves it before showing "sent". After a disconnection the browser asks for everything since the last message it received. Repeats are ignored.

**Calling.** The API issues a short-lived pass for one call after checking consent and blocks. Phone numbers never reach either browser. If calls fail, chat and scheduling still work.

**Outside services.** Every call has a time limit and limited retries with growing delays. The work waits in the queue.

## 6. What happens when something fails

| Failure                                     | User sees                                                  | System does                                                                            |
| ------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| One website or API server crashes | Nothing, or a brief chat reconnection | The edge sends requests to the other server, and systemd starts the program again |
| Database main server fails                  | Saving pauses for up to 2 minutes. Cached pages still open | Switches to the copy in the second zone. The browser retries with the same request key |
| Live notifications are cut | Brief chat reconnection | Browsers connect again and ask for everything they missed |
| Read copy fails or falls behind             | Nothing                                                    | Reads move to another copy or the primary                                              |
| Payment company fails                       | Payment shows as pending                                   | Never marks a payment as made without confirmation. Checks again and reconciles daily  |
| Worker crashes                              | Processing takes longer                                    | Unfinished job returns to the queue                                                    |
| One job fails repeatedly                    | A clear status on that item                                | Moves to a failed list and alerts staff                                                |
| SMS provider fails | A code goes by WhatsApp first, if that is set up, and email is offered for signing in | A notice is tried up to five times. The person on call is told |
| No reviewer is there | "Checking" stays | The case waits with its deadline. Nobody is marked as checked |
| Map provider fails | List, address and centre still show | Nothing to do |
| Video service fails                         | Photos show instead                                        | Retries later. The original is safe                                                    |
| Traffic surge | Search and property pages stay first | Limits for each address, cached pages, and the media worker with low priority. More servers are added by hand |
| Bad release | Nothing | One server is released after the other, each tried before it gets visitors. `roll-back.sh` returns to the release before |
| Mistaken deletion or corrupted data         | Affected items restored                                    | Point-in-time recovery to a separate database, then selective repair                   |
| Main hosting region lost                    | Outage, then restored service                              | Rebuild in a second Indian region from code and backups                                |
| Hosting account compromised | Outage | Restore from the copy held by another supplier or in another account |

Backups count only when restored. A restore is tested every month, and the regional recovery twice a year.

## 7. Speed

- Property pages are rendered on the server and made for each visit. The website keeps the answers it asks the API for five minutes, and a price or status change clears them at once.
- Private pages and exact unit numbers are never cached publicly.
- Maps, 360 views and 3D models load only when they are needed.
- Images are resized and served as WebP, with space reserved so the page does not jump.
- Colonies and sectors have no official list for India. The seller chooses a city or locality, sets the pin and types the name freely. Every five minutes `src/clock/areas.ts` makes an area of three sellers who use one name within 2 km of each other. Its middle and size come from the pins. The keys of a property are made with the nearest official place, so a new or joined area never changes them.
- Search reads one prepared row for each public property (`search_row`), with indexes for place, map, price and words.
- `load/run.ts` compares the times of a filled database with the targets. Page size is not checked by the build.
- The load test ends with a sudden jump to ten times the usual visits.

The website does not resize images. Images are prepared by the workers, which removes work and one source of recent security flaws.

## 8. Security

### Access

- Users sign in with a one-time code or a passkey. Codes expire in 5 minutes, allow 5 attempts and are limited by number, device and network to stop SMS abuse.
- Sessions are random values in secure cookies, stored as hashes and revocable from the account page.
- Staff need a passkey: staff requests are refused in any session that was started with a code. Access follows the role, is granted for a limited time for private documents, and is logged.
- Every request checks ownership on the server. Tests cover each role against each action.
- The database applies row rules to every table that is not public, so a missed check in the API still shows nothing. The person is named inside each transaction, which works with a shared connection pool.

### Data

- TLS 1.3 where supported, 1.2 at minimum. Private papers and backups are encrypted by our programs. The disks of the database and of the file store must be encrypted by the host.
- Phone numbers, email addresses and nominees are also encrypted field by field, with keys held outside the database.
- Aadhaar numbers are never stored. We keep the provider's result, reference, method and date.
- Secrets can lie in the protected store of systemd, or in a file only root can read. None are in code. Each encrypted value names its key, so old keys open old values until `manage rotate` has written them again.
- The API's database role cannot read contacts or their hashes. Database functions return only a match for a known hash, or the signed-in person's own contact.

### Code and suppliers

- A page runs only our own scripts, and those written into it only when their hash was named at the build (`apps/web/src/middleware.ts`). Browsers report what they refused, without personal data.
- The website program has no database password, storage keys or supplier secrets. This matters: [CVE-2026-126187](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3), a critical flaw in React server packages, let strangers run code on affected servers. Fixed React packages start at 19.3.1 on the current line.
- Critical security updates are applied within 48 hours, others within 14 days.
- New package versions wait 7 days before use, except security fixes. Install scripts are blocked but for two, both for Linux, versions are locked, and builds hold no production secrets.
- Packages are checked for known flaws and the history for secrets by the workflow (`.github/workflows/check.yml`). It runs for each pull request and on `main`.
- An independent penetration test happens before launch and yearly after it.

### Main threats

| Threat                                       | Control                                                                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Impersonated owner                           | Identity check, ownership evidence, staff review and live video for risky land, freeze on competing claims |
| Fake or copied listing                       | Identity key, photo matching, review queue                                                                 |
| Copying of listings and contact data by bots | Rate limits, firewall, no phone numbers in pages                                                           |
| Account takeover                             | Device alerts, passkeys, fresh check before sensitive changes                                              |
| Fraud in chat                                | Payment and link warnings, one-step report, limits for new accounts                                        |
| Harmful upload                               | Quarantine, isolated processing, safe file types                                                           |
| Dishonest staff                              | Least access, view log, two people for merges and bans                                                     |
| Overload attack                              | CDN, firewall and per-action limits                                                                        |

## 9. User safety

- Block, report and leave are available in every chat and call.
- A buyer sees the seller's checks before asking for a visit. A seller can ask for an identity check before taking calls.
- A visitor can share visit time, place and the other person's name with a trusted contact.
- Visit pages show the emergency number 112 and basic safety advice.
- Payment requests in a chat show a warning. Three upheld reports about messages restrict the account.
- Chat checks for scams run on our own servers. Staff read a conversation only after a report or a legal order, and each access is logged.
- Users are told about the automated checks and can appeal decisions.
- Accounts are for adults aged 18 or over.

## 10. Law built into the system

This maps the legal duties to controls. A lawyer must confirm it.

| Duty                                                     | Control                                                                                            | Evidence kept                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------- |
| DPDP: notice and consent                                 | Separate consent per purpose, by version and language, as easy to withdraw as to give              | Consent record                         |
| DPDP: user rights                                        | Download, correct, delete and nominate from the account page                                       | Request log with deadlines             |
| [DPDP Rule 6](https://dpdprules.org/rules/6): safeguards | Encryption, access control, access logs, backups, supplier contracts, one-year logs                | Audit records and contract register    |
| DPDP: breach                                             | Prepared notices for users and the Board, with a 72-hour timer                                     | Incident record                        |
| CERT-In: 6-hour reporting                                | On-call process and prepared form                                                                  | Incident timeline                      |
| CERT-In: logs and time                                   | Logs kept in India for one year, clocks traceable to NIC or NPL                                    | Log checks                             |
| IT Rules: complaints                                     | Separate timers for 2, 3 and 36 hours and 7 days                                                   | Ticket history                         |
| E-Commerce Rules                                         | Grievance contact, 48-hour acknowledgement, ranking page, advert labels, yearly dark pattern audit | Published pages and audit report       |
| RERA                                                     | Publishing gate, state rule set, captured registration result                                      | Snapshot with date                     |
| State land and rent law                                  | Versioned rules with start dates                                                                   | Which rule version approved each offer |
| Legal orders                                             | Preserve named records without stopping other deletion                                             | Order register                         |

### How long data is kept

Starting periods, to be confirmed by the lawyer:

| Data                     | Period                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Account                  | Hidden at once on deletion. Erased or made anonymous once the one-year minimum has passed                                             |
| Identity result          | While the account is active, plus one year                                                                                            |
| Ownership documents      | One year after the check or offer closing, whichever is later. Staff open them only for a named case                                   |
| Call recordings          | Not on the server, which keeps only the agreement. The recording lies on the device of the person                                                                                                                              |
| Chat                     | One year after the last message                                                                                                       |
| Reports and land records | One year after the decision, or after the record was looked up                                                                        |
| Saved things             | One year, if the account was not used in that time                                                                                    |
| Access and security logs | One year                                                                                                                              |
| Records named in an order | Until the hold is released by a second person                                                                                         |
| Closed price history     | Kept without personal details                                                                                                         |
| Backups                  | 35 days. Deletions are applied again after any restore                                                                                |

[DPDP Rule 8(3)](https://dpdprules.org/rules/8) requires personal data and related logs to be kept for at least one year from processing, even if the account is deleted. It is due to start on 13 May 2027. This pulls against keeping sensitive papers for less time, so only a named case opens them and they are erased when allowed. The lawyer must confirm whether shorter periods are possible.

Personal data is stored in India. SMS, email, identity, video and call suppliers may process some data elsewhere, so each needs a contract, a listed purpose and a location check.

## 11. Build, release and monitoring

- **Environments:** local, automated test, staging and production. Local and automated test work now, and the others need hosting. Production data is never copied to the others.
- **Checks on every change:** types, lint, tests of the server and database against a real PostgreSQL, browser tests, module borders, and that documents and code agree.
- **Release:** one server after the other, each out of turn while it changes and tried before it returns (`deploy/release.sh`).
- **Database changes:** add first, move data, remove in a later release. Old and new versions of the program must both work throughout. The release script refuses a migration that takes something away unless it is named.
- **Feature switches:** risky changes can be turned off with `SWITCHES`, and fees and adverts by an administrator.
- **Monitoring:** figures at `/metrics`, warnings to the person on call, and logs without message text, numbers or documents. [16-runbooks.md](16-runbooks.md) has a page for each alarm.
- **Alerts:** on late tasks, waiting jobs, messages that cannot be sent, backups, disk space and cases near their deadline.
- **Failure drills:** crash a server, kill the database, block each supplier and fill a queue in staging before launch, then every quarter.

## 12. Code layout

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

## 13. Production and growth

| Part            | Launch setup                                              | How it grows                                                        |
| --------------- | --------------------------------------------------------- | ------------------------------------------------------------------- |
| Programs | Two servers in two zones | More servers in the list of the edge |
| Database        | Primary, synchronous standby and one read copy            | Larger machine, more read copies, then partition the biggest tables |
| Files | S3-compatible store behind a CDN | No change needed |
| Calls           | Two servers                                               | More servers by region                                              |
| Recovery region | Backups, file copies and infrastructure code              | Running database copy, if the 4-hour target must be shorter         |

### While there is no hosting

All programs run on a developer's machine with one copy each. This builds and tests every feature. It cannot prove failover between zones, internet speed or full load, so those tests stay open until real hosting exists.

### Moving between providers

1. Install the same release in the new place.
2. Copy files in advance, then keep copying the changes.
3. Replicate the database. Small moves can use a backup and restore instead.
4. Pause saving for a few minutes, confirm that counts and checksums match, then change the web address.
5. Keep the old place for 7 days so that the move can be reversed. After new data is saved in the new place, going back means copying that data back first.

Rules that keep this easy: settings come only from the environment, no files are kept on server disks outside the storage service, no supplier's own identifiers appear in links or tables, and each move is rehearsed first.

## 14. Cost guide

| Item                                                    | Cost                                                                                                                                                                                                           |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development now                                         | No hosting or licence cost                                                                                                                                                                                     |
| Database, primary and standby                           | About $350 a month before storage for db.m7g.large in Mumbai, estimated from the [single-server rate](https://bminfotrade.com/blog/cloud-computing/aws-rds-pricing-2026-mysql-postgresql-and-sql-server-costs) |
| Read copy                                               | About $175 a month more at the same size                                                                                                                                                                       |
| Identity checks                                         | Very roughly ₹3 to ₹8 for Aadhaar and ₹2 to ₹5 for PAN, from third-party guides                                                                                                                                |
| Containers, cache, CDN, firewall, calls, SMS, telephony | Not priced. Needs a traffic estimate and quotes                                                                                                                                                                |

Before real users join, money is also needed for legal review, SMS registration and an independent security test.

## 15. Prove before building everything

| Question                                 | Test                                               | Pass                                     |
| ---------------------------------------- | -------------------------------------------------- | ---------------------------------------- |
| Which map finds local addresses?        | 200 real addresses with three providers            | Best result within 100 m on at least 85% |
| Do browser calls work on local networks? | 50 calls across Jio, Airtel, Vi and home broadband | 95% connect, with clear audio            |
| Is search fast enough?                   | 1 million generated properties                     | 95% within 500 ms                        |
| Does likely-match find repeats?          | 500 labelled pairs, including Hindi and English    | 95% found, with under 5% false alarms    |
| Do 360 views run on a cheap phone?       | Mid-range Android phone on a slow connection       | Opens within 5 seconds without crashing  |

## 16. Tests of the running programs

The crash test in `apps/server/test/crash.test.ts` runs the real programs. While four writers send messages and one lists houses without a pause, it kills the API three times without warning, cuts every database connection three times, kills the worker and restarts the database. Every confirmed message exists once and in order, every house has one page, and every job finishes.

[18-speed.md](18-speed.md) has the load measurements.

## 17. Built now and waiting

| Part | Built now | Waits for |
| --- | --- | --- |
| Codes by WhatsApp, SMS and email | Senders for WhatsApp Business, any SMTP server and any SMS web address, tried against stand-ins | An approved WhatsApp Business account with its template, a registered SMS sender with templates, and an email service |
| Identity checks | Staff review of an encrypted paper. Full Aadhaar numbers are refused, masked cards are refused until the lawyer has answered | A licensed identity provider |
| Calls | Voice and video directly between two browsers, recording by agreement | A server for the relay. Its passwords and settings are ready. Without it some networks fail, and each browser can learn the other's internet address |
| Masked calls | The work around them is built and switched off. The adapter for a real supplier is not | A licensed telephony provider |
| Payments | Fee for listings, sponsored places, local adverts, invoices, refunds and signed notices, switched off. The adapter for Razorpay is built and not yet tried with test keys | Razorpay test keys, then a contract and a decision to charge |
| Files | A folder or an S3-compatible store, direct uploads that resume, encrypted papers | A store in India. The real service of a supplier was not tried yet |
| Pictures and videos | Checks of type, size, malware, place data and text. Unsuitable content is taken back on a report | Nothing. A model can be added if the owner asks |
| Video | MP4 and MOV as uploaded | FFmpeg for smaller copies |
| 3D scans and HEIC | GLB models, 360 photos and video, and hosted tours. Scans and HEIC photos are taken | A viewer chosen by test, and a licensed HEIC reader |
| Malware scan | Every upload is scanned first, tried against a stand-in scanner | A server with ClamAV |
| Backup and restore | Encrypted nightly backup, and a restore that checks every row and file ([17-recovery.md](17-recovery.md)) | A place in a second region |
| Servers | Files and scripts in `deploy/`, never run on a server | Hosting |
| Registered prices | Built and switched off, tried against a stand-in | A licence for sums of registered sales |
| RERA registers | Numbers are compared with a register when one is added. None is | A way in that the owner of a register allows |
| Land records | Staff enter a record with its source and date | A provider whose terms allow it |
| Village and ward codes | Import with a trial run, approval and way back. Places of the first city have provisional codes | The official list |
| State rules | Rules of the first state, marked as not reviewed | A lawyer. A state opens only when two administrators agree |
| Map | Mappls and Google behind one file, tried with a plain grid and a stand-in for Google only | A key, and pictures of the border |
| Distances | Straight line, and labelled so | A routing service for travel distance |
| Legal pages | English drafts, which production does not show | A lawyer's text in both languages |
| Checks on every change | `pnpm check` and a workflow for each pull request and `main` | A decision to spend build minutes |

## 18. Decisions left until funding

1. Hosting provider and size.
2. Identity, SMS and map providers, after quotes and a check of where they store data.
3. A call relay on our own server or a hosted one, placed in India.
4. Monthly spending limit.

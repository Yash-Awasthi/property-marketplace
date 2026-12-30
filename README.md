# Property marketplace

A website to buy, sell and rent homes, buildings and land. It starts in one city and expands across India. Each real property has one page that shows all of its approved sellers.

The website, API, background worker and staff console work on a developer's machine in English and Hindi. Nothing is hosted. [The architecture](docs/04-architecture.md#16-what-waits-for-somebody-outside) lists what waits for a supplier, a lawyer or hosting. "Naksha" is a working name, changed with `SITE_NAME`.

## Run it

Needs [Node.js 26](https://nodejs.org) and pnpm 12 (`npm install -g pnpm`), on Windows, macOS or Linux. Nothing else: no database, no keys, no accounts with suppliers.

```text
git clone https://github.com/Yash-Awasthi/property-marketplace.git
cd property-marketplace
pnpm install
pnpm dev                     everything, on http://localhost:4310
pnpm demo                    the same with a full market, to show to people
pnpm check                   lint, borders, documents, types, tests and build
pnpm --filter web e2e        browser tests, after a build and with pnpm dev stopped
```

`pnpm dev` starts its own PostgreSQL. The first start takes about a minute: it makes the database and fills it with invented properties, people, chats, visits, a report and a listing that waits for a reviewer. Everything is kept in `.data`. Delete that folder to start again.

`pnpm demo` builds the site and fills a copy of its own in `.data/demo`, once, which takes some minutes: about 370 invented properties in Raipur and other towns, with several sellers on many of them, projects, PGs, reviews, a year of prices and verified sellers. Every property page says that it is a demonstration. Listings are confirmed again at each start, so it looks the same on every day. Not at the same time as `pnpm dev`.

### Our own map

While developing, pages show our own map when it lies in `.data/map`, and otherwise a plain grid. The streets and names are from OpenStreetMap. Take the program `pmtiles` from [its releases](https://github.com/protomaps/go-pmtiles/releases) and the date of a recent [daily file](https://maps.protomaps.com/builds), then get India (about 5.5 GB), or with `--bbox=80.1,17.7,84.5,24.2` and the name `chhattisgarh.pmtiles` only that state (about 230 MB):

```sh
pmtiles extract https://build.protomaps.com/20261230.pmtiles .data/map/india.pmtiles --bbox=68.0,6.5,97.5,37.1 --maxzoom=15
```

From [basemaps-assets](https://github.com/protomaps/basemaps-assets), copy `fonts` to `.data/map/fonts` and `sprites/v4` to `.data/map/sprites`.

`node tools/map-areas.mjs <sources> ../../.data/map` in `apps/web` makes the lines of India and its states, and the lists of districts and tehsils in `public/map-areas`. It reads these from the folder of sources:

| File | From |
| --- | --- |
| `subdistricts.csv` | The official list of the Local Government Directory, [as collected each day](https://github.com/ramSeraph/opendata/releases/tag/lgd-latest). Now that of 8 December 2026 |
| `local.csv` | [An older list with names in the local language](https://gist.github.com/planemad/b2195c7feb506f8436659f36da1e58af) |
| `sub.geojson` | [Outlines of tehsils](https://bharatlas.com/view/lgd_subdistricts), CC0 |
| `states.geojson` | [Outlines of states by the Survey of India](https://bharatlas.com/view/soi_states) |
| `geonames/IN.txt` | [GeoNames](https://download.geonames.org/export/dump/), CC BY 4.0, for tehsils younger than the outlines |

Of the 7,112 tehsils, 6,117 have an outline, 800 stand where a place of their name is, and 195 show only their district or state.

PostgreSQL does not start from an administrator or root shell, so use an ordinary one. If a port is taken, set `PORTS`, for example to `55433,4330,4311`, for the database, the API and the website.

| Sign in with | Person          |
| ------------ | --------------- |
| 9000000001   | Owner           |
| 9000000002   | Broker          |
| 9000000003   | Builder         |
| 9000000004   | Buyer           |
| 9000000005   | Reviewer        |
| 9000000006   | Second reviewer |
| 9000000007   | Administrator (Yash) |
| 9000000008   | Second administrator (Swastik) |

The code appears on the sign-in page. Staff work is at `/en/staff`.

## Run it for real

The settings are in `apps/server/src/env.ts`, and `deploy/site.env.example` shows a full set. In production the programs refuse to start when a safety setting is missing: own keys and database passwords, an SMS or email sender, the malware scanner, the log and backup folders, the person to warn, and an HTTPS address.

```text
pnpm --filter server manage keys           print new secret keys
pnpm --filter server manage migrate        create or update the database
pnpm --filter server manage prepare        starting places and rules, on an empty database
pnpm --filter server api                   requests and live connections
pnpm --filter server worker                checks, media, notices and deadlines
pnpm --filter server manage admin <number> make the first administrator, once
pnpm --filter server manage backup-keys    print a backup key pair. Run it on another computer
pnpm --filter server manage backup         write an encrypted backup, each night
pnpm --filter server manage restore        fill an empty database and files folder from a backup
pnpm --filter server manage rotate         write contacts and papers again with a new key
```

`manage` needs `OWNER_DATABASE_URL`. The API and worker use their own logins, members of the roles `marketplace_app` and `marketplace_worker`. The website needs `API_URL` at build time and `SITE_URL` when it runs. `MAP_SUPPLIER` (mappls) and `MAP_KEY`, also at build time, switch the map on. Without them the pages show lists only. Set `PROXY_HOPS` to the number of your own proxies in front of the API, and `TURN_URLS` with `TURN_SECRET` to our own relay for calls.

The [deploy folder](deploy/README.md) has the files for two application servers and a database with a standby, a release script and the way back. They have not been run on a server yet. [Testing and operations](docs/10-testing-operations.md) covers backup and key changes, [16](docs/16-runbooks.md) has a page for each alarm, and [17](docs/17-recovery.md) says what to do when something is lost.

## Documents

| Document | Read it for |
| --- | --- |
| [08 Screens](docs/08-screens.md) | The site today: roles, what each may do, all pages, menus, options and limits |
| [Future plans](docs/future-plans.md) | What is left to build, to try and to do before launch |
| [Questions](docs/questions.md) | What the client, a lawyer or an accountant must still answer |
| [03 Listing](docs/03-requirements.md) and [05 Platform requirements](docs/05-platform-requirements.md) | Decisions, scope and rules |
| [04 Architecture](docs/04-architecture.md) | Technology, storage, failure handling, security, law, cost |
| [06 Data model](docs/06-data-model.md) | Every table, and who may see its rows |
| [07 Interface](docs/07-api.md) | Every request, errors and live events |
| [26 Import file](docs/26-import-format.md) and [28 Partner interface](docs/28-partner-interface.md) | Many listings at once, and programs of offices |
| [09 Privacy and security](docs/09-privacy-security.md) | Personal data, risks, incident plan |
| [10 Testing and operations](docs/10-testing-operations.md) | Tests, releases, alerts, keys |
| [16 Runbooks](docs/16-runbooks.md) and [17 Recovery](docs/17-recovery.md) | One page for each alarm, and what to do when something is lost |
| [18 Speed](docs/18-speed.md) | What was measured on a full database |
| [20 Suppliers](docs/20-data-suppliers.md) | How each outside service is switched on |
| [Legal lessons](docs/legal-lessons.md) and [01 User research](docs/01-user-research.md) | Court cases since 2006, and what people like, dislike and lose money to |

### Legal drafts, not for publication

[Privacy notice](docs/legal/privacy-notice.md), [terms of use](docs/legal/terms-of-use.md), [grievance policy](docs/legal/grievance-policy.md), [listing and ranking policy](docs/legal/listing-ranking-policy.md), [fair design](docs/legal/fair-design.md). A lawyer must review them.

## Database

The files in `database/` run once each, in number order, on PostgreSQL 18 with a UTF-8 locale. Never change a file that has run anywhere: add the next number. `pnpm test` also runs the rule tests in `database/tests/` on a throwaway database.

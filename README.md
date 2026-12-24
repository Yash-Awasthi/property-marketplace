# Property marketplace

A website to buy, sell and rent homes, buildings and land. It starts in Raipur and expands across India. Each real property has one page that shows all of its approved sellers.

The website, API, background worker and staff console work on a developer's machine in English and Hindi. Nothing is hosted. [Section 17 of the architecture](docs/04-architecture.md) lists what waits for a supplier, a lawyer or hosting. "Naksha" is a working name, set in `apps/web/lib/site.ts`.

## Run it

Needs Node.js 26 and pnpm.

```text
pnpm install
pnpm dev                     everything, on http://localhost:4310
pnpm check                   lint, types, tests and build
pnpm --filter web e2e        browser tests, after a build and with pnpm dev stopped
```

`pnpm dev` starts its own PostgreSQL, so nothing else has to be installed. It adds invented properties and people the first time and keeps everything in `.data`. Delete that folder to start again.

| Sign in with | Person          |
| ------------ | --------------- |
| 9000000001   | Owner           |
| 9000000002   | Broker          |
| 9000000003   | Builder         |
| 9000000004   | Buyer           |
| 9000000005   | Reviewer        |
| 9000000006   | Second reviewer |
| 9000000007   | Administrator   |

The code appears on the sign-in page. Staff work is at `/en/staff`.

## Run it for real

The settings are in `apps/server/src/env.ts`, and `deploy/site.env.example` shows a full set. In production the programs refuse to start when a safety setting is missing: own keys and database passwords, an SMS or email sender, the malware scanner, the log and backup folders, the person to warn, and an HTTPS address.

```text
pnpm --filter server manage keys           print new secret keys
pnpm --filter server manage migrate        create or update the database
pnpm --filter server api                   requests and live connections
pnpm --filter server worker                checks, media, notices and deadlines
pnpm --filter server manage admin <number> make the first administrator, once
pnpm --filter server manage backup-keys    print a backup key pair. Run it on another computer
pnpm --filter server manage backup         write an encrypted backup, each night
pnpm --filter server manage restore        fill an empty database and files folder from a backup
pnpm --filter server manage rotate         write contacts and papers again with a new key
```

`manage` needs `OWNER_DATABASE_URL`. The API and worker use their own logins, members of the roles `marketplace_app` and `marketplace_worker`. The website needs `API_URL` at build time and `SITE_URL` when it runs. `MAP_SUPPLIER` (mappls) and `MAP_KEY`, also at build time, switch the map on. Without them the pages show lists only. Set `PROXY_HOPS` to the number of your own proxies in front of the API, and `TURN_URLS` with `TURN_SECRET` to our own relay for calls.

The [deploy folder](deploy/README.md) has example files for one Linux server. They have not been run yet. The [runbooks](docs/10-testing-operations.md) cover backup, restore and key changes.

## Documents

| Document                                                     | Read it for                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| [01 User research](docs/01-user-research.md)                 | What people like and dislike, land and fraud problems, Raipur    |
| [02 Product plan](docs/02-product-plan.md)                   | Scope, 54 features, compliance, modules                          |
| [03 Listing requirements](docs/03-requirements.md)           | Property, offers, location, duplicates, media, rent, state rules |
| [04 Architecture](docs/04-architecture.md)                   | Technology, storage, failure handling, speed, security, law      |
| [05 Platform requirements](docs/05-platform-requirements.md) | Accounts, search, chat, trust, staff, advanced features          |
| [06 Data model](docs/06-data-model.md)                       | Tables, rules and test results                                   |
| [07 Interface](docs/07-api.md)                               | Requests, errors and live events                                 |
| [08 Screens](docs/08-screens.md)                             | Pages, journeys and states                                       |
| [09 Privacy and security](docs/09-privacy-security.md)       | Personal data, risks, incident plan                              |
| [10 Testing and operations](docs/10-testing-operations.md)   | Tests, releases, alerts, runbooks                                |
| [11 Build plan](docs/11-build-plan.md)                       | Work order, definition of done, checklists                       |
| [12 Real estate plan](docs/12-real-estate-plan.md)           | Other portals, our answer, next modules                          |
| [13 Launch readiness plan](docs/13-launch-readiness-plan.md) | Recovery, evidence, legal duties, self-hosting                    |

### Legal drafts, not for publication

[Privacy notice](docs/legal/privacy-notice.md), [terms of use](docs/legal/terms-of-use.md), [grievance policy](docs/legal/grievance-policy.md), [listing and ranking policy](docs/legal/listing-ranking-policy.md). A lawyer must review them.

## Database

The files in `database/` run once each, in number order, on PostgreSQL 18 with a UTF-8 locale. Never change a file that has run anywhere: add the next number. `pnpm test` also runs the rule tests in `database/tests/` on a throwaway database.

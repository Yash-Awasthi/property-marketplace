# Property marketplace

A website to buy, sell and rent homes, buildings and land. It starts in Raipur and expands across India. Each real property has one page that shows all of its approved sellers.

The website, API, background worker and staff console work on a developer's machine in English and Hindi. Nothing is hosted. [Section 17 of the architecture](docs/04-architecture.md) lists what waits for a supplier, a lawyer or hosting. "Naksha" is a working name, changed with `SITE_NAME`.

## Run it

Needs Node.js 26 and pnpm.

```text
pnpm install
pnpm dev                     everything, on http://localhost:4310
pnpm check                   lint, borders, documents, types, tests and build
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

The [deploy folder](deploy/README.md) has the files for two application servers and a database with a standby, a release script and the way back. They have not been run on a server yet. [Testing and operations](docs/10-testing-operations.md) covers backup and key changes, [16](docs/16-runbooks.md) has a page for each alarm, and [17](docs/17-recovery.md) says what to do when something is lost.

## Documents

| Document | Read it for |
| --- | --- |
| [Master plan](master-plan.md) | Order of work, tasks, findings and open questions |
| [04 Architecture](docs/04-architecture.md) | Technology, storage, failure handling, speed, security, law, what waits |
| [06 Data model](docs/06-data-model.md) | Every table, and who may see its rows |
| [07 Interface](docs/07-api.md) | Every request, errors and live events |
| [08 Screens](docs/08-screens.md) | Pages, journeys and states |
| [09 Privacy and security](docs/09-privacy-security.md) | Personal data, risks, incident plan |
| [10 Testing and operations](docs/10-testing-operations.md) | Tests, releases, alerts, keys |
| [15 Decisions](docs/15-decisions.md) | What was decided, by whom and why |
| [16 Runbooks](docs/16-runbooks.md) | One page for each alarm |
| [17 Recovery](docs/17-recovery.md) | What to do when something is lost |
| [18 Speed](docs/18-speed.md) | What was measured on a full database |
| [02 Product plan](docs/02-product-plan.md), [03 Listing](docs/03-requirements.md) and [05 Platform requirements](docs/05-platform-requirements.md) | Scope, features, compliance and rules |
| [01 User research](docs/01-user-research.md) | What people like and dislike, fraud, Raipur |
| [11](docs/11-build-plan.md), [12](docs/12-real-estate-plan.md), [13](docs/13-launch-readiness-plan.md) and [14](docs/14-baseline.md) | Earlier plans, kept as a record |

### Legal drafts, not for publication

[Privacy notice](docs/legal/privacy-notice.md), [terms of use](docs/legal/terms-of-use.md), [grievance policy](docs/legal/grievance-policy.md), [listing and ranking policy](docs/legal/listing-ranking-policy.md). A lawyer must review them.

## Database

The files in `database/` run once each, in number order, on PostgreSQL 18 with a UTF-8 locale. Never change a file that has run anywhere: add the next number. `pnpm test` also runs the rule tests in `database/tests/` on a throwaway database.

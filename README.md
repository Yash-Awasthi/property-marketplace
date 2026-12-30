# Property marketplace

A website to buy, sell and rent homes, buildings and land. It starts in one city and expands across India. Each real property has one page that shows all of its approved sellers.

The website, API, background worker and staff console work on a developer's machine in English and Hindi. Nothing is hosted. [Section 17 of the architecture](docs/04-architecture.md) lists what waits for a supplier, a lawyer or hosting. "Naksha" is a working name, changed with `SITE_NAME`.

## Run it

Needs [Node.js 26](https://nodejs.org) and pnpm 12 (`npm install -g pnpm`), on Windows, macOS or Linux. Nothing else: no database, no keys, no accounts with suppliers.

```text
git clone https://github.com/Yash-Awasthi/property-marketplace.git
cd property-marketplace
pnpm install
pnpm dev                     everything, on http://localhost:4310
pnpm check                   lint, borders, documents, types, tests and build
pnpm --filter web e2e        browser tests, after a build and with pnpm dev stopped
```

`pnpm dev` starts its own PostgreSQL. The first start takes about a minute: it makes the database and fills it with invented properties, people, chats, visits, a report and a listing that waits for a reviewer. Everything is kept in `.data`. Delete that folder to start again.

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
| [Future plans](docs/future-plans.md) | What is to be built next, and why |
| [04 Architecture](docs/04-architecture.md) | Technology, storage, failure handling, speed, security, law, what waits |
| [06 Data model](docs/06-data-model.md) | Every table, and who may see its rows |
| [07 Interface](docs/07-api.md) | Every request, errors and live events |
| [08 Screens](docs/08-screens.md) | The site today: roles, what each may do, all pages, menus, options and limits |
| [09 Privacy and security](docs/09-privacy-security.md) | Personal data, risks, incident plan |
| [10 Testing and operations](docs/10-testing-operations.md) | Tests, releases, alerts, keys |
| [16 Runbooks](docs/16-runbooks.md) | One page for each alarm |
| [17 Recovery](docs/17-recovery.md) | What to do when something is lost |
| [18 Speed](docs/18-speed.md) | What was measured on a full database |
| [03 Listing](docs/03-requirements.md) and [05 Platform requirements](docs/05-platform-requirements.md) | Scope, features, compliance and rules |
| [01 User research](docs/01-user-research.md) | What people like and dislike, fraud, land |

### Legal drafts, not for publication

[Privacy notice](docs/legal/privacy-notice.md), [terms of use](docs/legal/terms-of-use.md), [grievance policy](docs/legal/grievance-policy.md), [listing and ranking policy](docs/legal/listing-ranking-policy.md). A lawyer must review them.

## Database

The files in `database/` run once each, in number order, on PostgreSQL 18 with a UTF-8 locale. Never change a file that has run anywhere: add the next number. `pnpm test` also runs the rule tests in `database/tests/` on a throwaway database.

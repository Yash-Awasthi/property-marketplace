# Property marketplace

A website to buy, sell and rent homes, buildings and land. It starts in Raipur and expands across India. Each real property has one page that shows all of its approved sellers.

Current state: planning documents, a tested database schema and the landing page in English and Hindi. "Naksha" is a working name, set in `apps/web/lib/site.ts`.

## Run it

Needs Node.js 26 and pnpm.

```text
pnpm install
pnpm dev                     website on http://localhost:4310
pnpm check                   lint, types, tests and build
pnpm --filter web e2e        browser tests, after a build
```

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

### Legal drafts, not for publication

[Privacy notice](docs/legal/privacy-notice.md), [terms of use](docs/legal/terms-of-use.md), [grievance policy](docs/legal/grievance-policy.md), [listing and ranking policy](docs/legal/listing-ranking-policy.md). A lawyer must review them.

## Database

Run the files in `database/` in number order on an empty PostgreSQL 18 database, then the files in `database/tests/` in the same order. The tests add sample data, so never run them on a real database.

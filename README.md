<h1 align="center">Naksha</h1>

<p align="center">
  <strong>Every property once. All its sellers together.</strong><br />
  A marketplace for homes, buildings and land in India, in English and Hindi.
</p>

<p align="center">
  <a href="#run-it">Run it</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="AGENTS.md">AGENTS.md</a>
</p>

![Home page](docs/images/home.webp)

On most property sites one flat appears again and again, each time with another price and another seller. Here a real place has **one page**, and everybody who may sell it stands on that page with their proof beside them.

<table>
  <tr>
    <td width="50%"><img src="docs/images/search.webp" alt="Search with the map" /></td>
    <td width="50%"><img src="docs/images/property.webp" alt="A property with its sellers" /></td>
  </tr>
  <tr>
    <td valign="top"><strong>Search</strong><br />Type a sentence in either language, draw an area, or walk the map.</td>
    <td valign="top"><strong>One property, every seller</strong><br />Price, costs, checks and rating of each, side by side.</td>
  </tr>
  <tr>
    <td><img src="docs/images/chat.webp" alt="A chat with a seller" /></td>
    <td><img src="docs/images/prices.webp" alt="Asking prices by district" /></td>
  </tr>
  <tr>
    <td valign="top"><strong>Chat, call, visit</strong><br />All on the site. Nobody has to give a phone number away.</td>
    <td valign="top"><strong>Prices</strong><br />What people ask, by district and locality, over time.</td>
  </tr>
</table>

### On a phone

<p align="center">
  <img src="docs/images/home-phone.webp" width="24%" alt="Home on a phone" />
  <img src="docs/images/search-phone.webp" width="24%" alt="Search on a phone" />
  <img src="docs/images/chat-phone.webp" width="24%" alt="Chat on a phone" />
  <img src="docs/images/hindi-phone.webp" width="24%" alt="The site in Hindi" />
</p>

## What is inside

- **No repeated listings.** The same khasra, flat or house joins the page that exists. The database itself refuses a second one.
- **Proof before publishing.** Identity, ownership, the owner's yes to a broker, RERA, and photos made on the spot.
- **Safe contact.** Browser calls, visits both sides confirm, and messages that lead off the site are held back.
- **Rules of each state.** Deposits, tribal land and stamp duty, with source and start date.
- **A staff console** with work lists, deadlines, appeals, and two people for every serious step.
- **Light pages.** Rendered on the server. The home page loads under 15 kB of JavaScript.
- **An own map** from open data, with India's border as the Survey of India draws it.

## Run it

You need [Node.js 26](https://nodejs.org) and pnpm 12, on Windows, macOS or Linux. No database, keys or accounts.

```sh
npm install -g pnpm
git clone https://github.com/Yash-Awasthi/property-marketplace.git
cd property-marketplace
pnpm install
pnpm dev
```

Open **http://localhost:4310**. The first start takes about a minute, because it creates a database and fills it with invented people and properties.

| Command | What it does |
| --- | --- |
| `pnpm dev` | The whole system, with a small invented market |
| `pnpm demo` | The same with about 370 properties and a year of prices, to show to people, and with the map. Not together with `pnpm dev` |
| `pnpm map` | Fetches the map of Chhattisgarh, about 230 MB. `pnpm demo` does this by itself. `pnpm map india` fetches the whole country, about 5.5 GB, and is then shown instead |
| `pnpm check` | Lint, borders, documents, types, tests and build |
| `pnpm --filter web e2e` | Browser tests, after `pnpm build` |
| `pnpm test:breaks` | Breaks the rules in small ways, one by one, and shows what no test noticed |

Sign in with one of these numbers. The code appears on the sign-in page.

| Number | Person | Number | Person |
| --- | --- | --- | --- |
| 9000000001 | Owner | 9000000005 | Reviewer |
| 9000000002 | Broker | 9000000006 | Second reviewer |
| 9000000003 | Builder | 9000000007 | Administrator |
| 9000000004 | Buyer | 9000000008 | Second administrator |

Staff work is at `/en/staff`.

> PostgreSQL does not start from an administrator or root shell. Use an ordinary one. If a port is taken, set `PORTS=55433,4330,4311` for the database, the API and the website. Everything lies in `.data`: delete it to start again.

## How it works

```mermaid
flowchart LR
  B[Browser] --> W[Website<br/>Astro, React islands]
  B <-->|requests, live chat| A[API<br/>Fastify]
  W --> A
  A --> P[(PostgreSQL)]
  P --> K[Worker<br/>checks, media, alerts]
  K --> F[(Files)]
  B <-->|calls| B2[Other browser]
```

| Folder | Holds |
| --- | --- |
| `apps/web` | The website: pages in `src/pages`, views in `app`, shared parts in `components` and `lib` |
| `apps/server` | The API and the worker, one module for each area |
| `database` | Numbered SQL migrations and the tests of their rules |
| `deploy` | Servers, containers, alerts, release and the way back |
| `load` | Scripts that fill a database and measure speed |

TypeScript throughout: Astro 7, React 19, Fastify 5, Zod 4, PostgreSQL 18 with Kysely, pg-boss, WebSocket, WebRTC, MapLibre, sharp, FFmpeg. Tested with Vitest and Playwright.

## Documentation

| Product | Engineering | Operations |
| --- | --- | --- |
| [Overview](docs/product/overview.md): roles, proofs, rules, limits | [Architecture](docs/engineering/architecture.md): programs, failures, speed, security | [Configuration](docs/operations/configuration.md): settings, map, switches, suppliers |
| [Screens](docs/product/screens.md): every page, menu and tab | [Data model](docs/engineering/data-model.md): every table | [Running](docs/operations/running.md): tests, release, backup, keys |
| | [API](docs/engineering/api.md): every request and live event | [Runbooks](docs/operations/runbooks.md): one page for each alarm |
| | [Partner interface](docs/engineering/partner-interface.md) and [import file](docs/engineering/import-format.md) | [Recovery](docs/operations/recovery.md): when something is lost |
| | | [Privacy and security](docs/operations/privacy-security.md) |

To put it on a server, start with the [deploy folder](deploy/README.md).

## Status

Everything above runs on one machine. It is not hosted yet: payments, SMS, the public map and a few checks wait for a contract, a licence or a lawyer ([the list](docs/operations/configuration.md#suppliers)). The texts in `docs/legal` are drafts for a lawyer to review. "Naksha" is a working name, changed with `SITE_NAME`.

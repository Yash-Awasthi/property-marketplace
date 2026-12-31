# AGENTS.md

## Set up

Needs Node.js 26 and pnpm 12 (`npm install -g pnpm`). No `.env`, key, account or container.

```sh
pnpm install
pnpm --filter web exec playwright install chromium   # only for browser tests
```

## Run

Both commands keep running: start them in the background and wait until http://localhost:4310/en answers. Never run both at once.

| Command | Gives | Data |
| --- | --- | --- |
| `pnpm dev` | A small market, reloads on change. A plain grid for a map unless `pnpm map` was run | `.data/postgres`, `.data/files` |
| `pnpm demo` | The built site with a full market and the map. The first run downloads about 230 MB and fills the market for some minutes | `.data/demo` |

- Ports: website 4310, API 4320, PostgreSQL 55432. Others: `PORTS=55433,4330,4311` (database, API, website).
- PostgreSQL refuses an administrator or root shell. From an elevated one on Windows: `runas /trustlevel:0x20000 "cmd /c pnpm dev"`.
- Map: `.data/map/india.pmtiles` if it is there, else `chhattisgarh.pmtiles`. `pnpm map india` is about 5.5 GB: ask first.
- Reset: ask first, stop the system, then delete its data folders from the table. Leave `.data/map`.
- Sign in at `/en/sign-in` with `900000000` and a last digit: 1 owner, 2 broker, 3 builder, 4 buyer, 5 and 6 reviewers, 7 and 8 administrators. The page shows the code. Staff pages: `/en/staff`.

## Check

| Command | When |
| --- | --- |
| `pnpm exec vp test run <words in the file name>` | While working. Not from an elevated shell |
| `pnpm lint`, `pnpm typecheck` | While working |
| `pnpm build`, then `pnpm --filter web e2e <file>` | After a visible change. Stop `pnpm dev` or `pnpm demo` first. Always build again after `pnpm demo` |
| `pnpm test:breaks` | After a change of a rule or its tests: breaks the rules one by one and shows what no test noticed |
| `pnpm check`, `pnpm check:tests` | Before a commit |

## Where things are

| Task | Look in |
| --- | --- |
| Page | `apps/web/src/pages` (route), `apps/web/app` (view) |
| Shared part, own controls | `apps/web/components`, `apps/web/src/own` |
| Request | `apps/server/src/modules/<area>` |
| Rule with a number | `apps/server/src/settings.ts` |
| Background work | `apps/server/src/clock` |
| Table | `database`, a new file with the next number |
| Product rules | [overview](docs/product/overview.md) |
| How it holds together | [architecture](docs/engineering/architecture.md) |

## Rules

- Never change an existing file in `database`.
- Never delete, skip or loosen a test to make it pass: correct the code. If the product should behave differently now, change the expected value and say so in the pull request. `pnpm check:tests` compares with `main`; only a person adds `--agreed` or the label `fewer-tests-agreed`.
- Write every text in English and Hindi: `t("Save", "सहेजें")` with `t` from `pick(lang)`.
- Check rights on the server and by row rules in the database, never only on the page.
- Load React on a public page only where something needs it. `apps/web/e2e/page-size.spec.ts` holds the limits.
- Use our own lists, calendars, tips and buttons, not those of the browser.
- Take sizes from `apps/web/lib/scale.ts` in scripts that place something on the screen.
- After a change of a table, request, page, menu, check or switch run `node scripts/check-docs.mjs --write` and fill in the last column.
- Never commit `.data`, keys or real people's data.

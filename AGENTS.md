# AGENTS.md

Instructions for coding agents. People start with [README.md](README.md).

## Set up

1. Check `node --version` (26 or later) and `pnpm --version` (12 or later). Without pnpm: `npm install -g pnpm`.
2. Run `pnpm install` in the root. It installs every workspace, and PostgreSQL and FFmpeg come with it.
3. Optional, for a real map in place of a plain grid: `pnpm map` (Chhattisgarh, about 230 MB) or `pnpm map india` (about 5.5 GB, ask the person first). It lands in `.data/map`, and is not in git. Delete the `.pmtiles` file there to fetch a newer one.
4. For browser tests: `pnpm --filter web exec playwright install chromium`.

No `.env`, key, account or container is needed.

## Run

```sh
pnpm dev
```

It keeps running, so start it in the background. Wait until http://localhost:4310/en answers. The first start takes about a minute.

| Service | Port |
| --- | --- |
| Website | 4310 |
| API | 4320 |
| PostgreSQL | 55432 |

| Problem | Do |
| --- | --- |
| PostgreSQL refuses to start as administrator or root | Use an ordinary shell. From an elevated one on Windows: `runas /trustlevel:0x20000 "cmd /c pnpm dev"` |
| A port is taken | Set `PORTS=55433,4330,4311` (database, API, website) |
| Old or broken data | Stop it, and ask before you delete `.data`: the map lies there too. `.data/postgres` alone resets the database |
| A full market is needed | `pnpm demo`, with its own data in `.data/demo`. Never together with `pnpm dev` |

Sign in at `/en/sign-in`. The code is shown on the page.

| Number | Role |
| --- | --- |
| 9000000001, 2, 3, 4 | Owner, broker, builder, buyer |
| 9000000005, 6 | Reviewers |
| 9000000007, 8 | Administrators |

## Check

| Command | When |
| --- | --- |
| `pnpm exec vp test run <words in the file name>` | While working. Server tests start their own PostgreSQL, so not from an elevated shell |
| `pnpm lint`, `pnpm typecheck` | While working |
| `pnpm check` | Before a commit: lint, borders, documents, types, tests, build |
| `pnpm build`, then `pnpm --filter web e2e <file>` | After a change that people see. Stop `pnpm dev` first |

## Where things are

| Task | Look in |
| --- | --- |
| A page | `apps/web/src/pages` for the route, `apps/web/app` for its view |
| A shared part, our own controls | `apps/web/components`, `apps/web/src/own` |
| A request | `apps/server/src/modules/<area>` |
| A rule with a number in it | `apps/server/src/settings.ts` |
| Background work | `apps/server/src/clock` |
| A table | A new file in `database`, with the next number |

Read [overview](docs/product/overview.md) for the rules of the product and [architecture](docs/engineering/architecture.md) for how it holds together.

## Rules

- Never change a file in `database` that exists. Add the next number.
- Every text is written in English and Hindi: `t("Save", "सहेजें")` with `t` from `pick(lang)`. `apps/web/lib/copy.test.ts` checks the pairs.
- A person's rights are checked on the server and by row rules in the database, never only on the page.
- Public pages stay light. React loads only where something needs it, and `apps/web/e2e/page-size.spec.ts` holds the limits.
- Use our own lists, calendars, tips and buttons, not those of the browser. In scripts that place something on the screen take sizes from `apps/web/lib/scale.ts`.
- After a change of a table, request, page, menu, check or switch run `node scripts/check-docs.mjs --write` and fill in the last column.
- Never commit `.data`, keys or real people's data.

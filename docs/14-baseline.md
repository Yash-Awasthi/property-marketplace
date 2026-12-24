# Baseline

State of commit `6f4d437`, recorded on 25 December 2026 on the development computer (Windows 11, 20 threads, 24 GB). Later failures that are not named here come from later work.

## Commands

| Command | Result | Time |
| --- | --- | --- |
| `pnpm lint` | Clean, 204 files | 10 s with a cold start |
| `pnpm typecheck` | Clean, both programs | 3 s |
| `pnpm build` | Done | 9 s |
| `pnpm audit --prod` | No known weak package | not timed |
| `pnpm test` | 201 of 201, three times in a row | not timed |
| `pnpm --filter web e2e` | 67 of 67 | not timed |

Lint, types and build were run on a clean copy on this day. The results of the last three rows are those of the run before the commit. A new test run on the clean copy was started and stopped, because the owner moved all test runs to the end of the work.

## Pages

Built site, demonstration data, eight requests each on the same computer. JavaScript is the size before compression of the files that the page names.

| Page | HTML | JavaScript | Middle time | Slowest |
| --- | --- | --- | --- | --- |
| Home, `/en` | 85 KB | 640 KB | 54 ms | 440 ms, the first request |
| Search, `/en/search?intent=sale` | 76 KB | 640 KB | 36 ms | 56 ms |
| Property, `/en/property/<id>` | 40 KB | 652 KB | 30 ms | 215 ms |

The number of database queries for each page and the time to first content in a browser were not measured. S4-11 measures both.

## Way from an empty database

Read in the code, not run by hand. `migrate` and `manage prepare` work. `manage admin` appoints one administrator. The path stops at the first reviewer: giving a staff role needs the yes of a second administrator, and the command refuses to appoint one while another is active. This is ADM-01, and S2-01 repairs it.

## Known failures

No command is red. The open findings are in section 7 of `master-plan.md`. Those that a green test run hides are OPS-05 (the tests run with the safety switches off and on fixed ports) and ADM-01 (no test starts from an empty production database).

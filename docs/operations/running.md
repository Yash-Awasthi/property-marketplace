# Running the service

Tests, releases, alerts, keys and routine work. Setting up a server is in the [deploy folder](../../deploy/README.md). One page for each alarm is in [runbooks.md](runbooks.md), and what to do after a loss in [recovery.md](recovery.md).

## Service targets

| Measure | Target |
| --- | --- |
| Availability of search, property pages and chat | 99.9% a month, about 43 minutes of allowed downtime |
| Confirmed data lost if a server or data centre zone fails | None |
| Recovery from a zone failure | Under 2 minutes, automatic |
| Data lost if the whole hosting region fails | At most 5 minutes |
| Recovery in a second Indian region | Under 4 hours, started by a person |

They hold once load and recovery tests on the real servers have shown them.

## Tests

`pnpm check` runs lint, module borders, documents, types, tests and the build. Browser tests run against a build: `pnpm --filter web e2e`.

| Type | Covers | When |
| --- | --- | --- |
| Rule tests | Prices, matching, state rules, deadlines, ranking | Every change |
| Database tests | Constraints, simultaneous edits, migrations up and back on real PostgreSQL | Every change |
| Interface tests | Every request, role, limit and error | Every change |
| Attack tests (`apps/server/test/attack`) | Every request with another person's records, every wrong role, broken and hostile input | Every change |
| Supplier tests | Success, delay, failure, repeat and wrong replies | Every change |
| Browser tests | Main journeys in Hindi and English, phone and desktop | Every change |
| Failure tests | Lost connection, closed browser, stopped server or worker | Every change for main journeys. Full set every release |
| Break tests (`pnpm test:breaks`) | Whether the rule tests notice when a rule is broken | Every change of a rule, and weekly |
| Speed tests | Times of the server on a filled database (`load/`) | Before each stage opens |
| Load tests | Expected traffic, twice that for an hour, and a jump to ten times | Before launch and after major changes |
| Security tests | Packages with known flaws, secrets in the history | Each run of the workflow. Independent test before launch and yearly |
| Accessibility | WCAG 2.2 AA, keyboard and screen reader | Automated on every change, by hand each release |
| Recovery | Database failover, restore and regional recovery | Restore monthly, region twice a year |

`scripts/check-tests.mjs` refuses a change that removes, switches off or loosens a test. A person who agrees to it gives the pull request the label `fewer-tests-agreed`. The workflow adds up what all parts of the tests ran and fails below the floors in `vite.config.ts`. Raise a floor when the tests reach more, and never lower one. After many new tests, whole runs with the reporter `json` and `node scripts/part.mjs --record <reports>` keep the parts of the workflow equal.

The crash test (`apps/server/test/crash.test.ts`) kills the API, the worker, the connections and the database while people write. Every confirmed message must exist once and in order, and every job must finish.

### Cases that must never fail

1. Two sellers submit the same khasra at the same moment: one property, two offers.
2. A message is sent as the connection drops: it appears once.
3. The API stops while saving an offer: everything or nothing is saved.
4. A worker stops while processing a video: the job finishes later and does not repeat visible effects.
5. The database primary changes: confirmed data remains and saving resumes.
6. A person asks for another person's document, chat, offer or invoice: refused.
7. A payment notice arrives twice, late or forged: the balance stays correct.
8. A blocked person tries every contact route: refused.
9. A new state rule starts at midnight Indian time: offers before and after use the right version.
10. A backup is restored: earlier deletions are applied again before anyone uses it.

## Release

1. All checks pass and another person reviews the change. `deploy/release.sh pack` runs them again and packs only when they pass.
2. Database change is tested on a recent-size copy with invented data.
3. Release to staging and run the main journeys.
4. `deploy/release.sh release-<id>.tar.gz` changes one server after the other. Each leaves its turn, is tried, and comes back. A migration that takes something away is refused unless named.
5. If errors rise, run `deploy/roll-back.sh`. The database stays as it is, so the release before must work with it.
6. Record the version, person, time and result.

No release happens during an open serious incident, except its fix.

A database change adds first, moves data, and removes in a later release, so the old and the new program both work throughout. Risky features can be turned off with [switches](configuration.md#switches). Production data is never copied to another environment.

## Alerts

Two ways lead to a person:

- The worker sends one message an hour at most to `ALERT_CONTACT`, with everything that is wrong: late tasks, waiting or failed jobs, silent programs, notices that could not be sent, late complaints, orders and reports near their time, backups, disk space, search rows and files.
- `deploy/alerts.yml` has the same limits, and those for failed requests, slow answers and live connections, for a monitoring program that reads `/metrics`. Prometheus and four Grafana boards are ready in `deploy/grafana` and start with the containers.

An outside watcher (`WATCHER_URL`) is asked each minute, and calls when the asking stops.

## Backup

1. Run `manage backup-keys` on a computer that is not the server. Put `BACKUP_PUBLIC_KEY` on the server. Two people keep `BACKUP_PRIVATE_KEY` offline. Without it no backup can be opened.
2. Point `BACKUP_DIR` to another disk or a mounted remote folder.
3. Run `manage backup` each night. `deploy/` has a timer for it.
4. Each month restore the newest backup on another machine and note the time it took.
5. One backup runs at a time. While it runs, removed files are only set aside, and are deleted when it ends.
6. The result, size and time are in the `system_run` row `backup`. "files missing" means the database names files that are not stored; the backup's log lists them.

To restore, follow the commands in the [deploy folder](../../deploy/README.md#restore-on-another-machine). Never restore over a live database. If the restore stops because a count, hash or key is wrong, run the same command again. The programs need the same `DATA_KEY`, `HASH_KEY` and old keys as before. Remove `BACKUP_PRIVATE_KEY` from the machine before you start them.

## Change the data key

1. Move the present `DATA_KEY` to `DATA_KEYS_OLD` and set a new one. Do the same with `HASH_KEY` and `HASH_KEYS_OLD`. Restart the API and worker.
2. Take a backup, then run `manage rotate`. Run it again until all four numbers are 0.
3. Empty `DATA_KEYS_OLD`. Keep the old key offline for `BACKUP_DAYS`, because older backups still need it.
4. Keep `HASH_KEYS_OLD` for a year, because the contacts of banned people who deleted their account are kept only as hashes and cannot be written again. It is also needed while owners still have broker requests to answer, for 14 days because of open invitations, and until each partner program has used its key once since the change. A key that was not used by then stops working and must be made again. Those still waiting have a `shown` of 9 letters in `partner_key`, the others 10.

## Legal order

1. A reviewer records it under Legal orders with the time it arrived. Records of the people named are kept from then on.
2. Ask the lawyer if the authority, the demand or the time is unclear.
3. Remove the item, give the information or refuse, and write what was done. An account is suspended only through the step that needs two people.
4. Another reviewer ends the hold when the lawyer agrees.

## Data incident

An administrator opens the incident, lists the people, writes the message in both languages and sends it. The times are in [privacy and security](privacy-security.md#incident-plan).

## Supplier outage

Confirm on the supplier's status page and our own measurements, switch if a second one exists, show the prepared notice, and let queued work continue afterwards. Never bypass a safety check.

## Moving to another provider

1. Install the same release in the new place.
2. Copy files in advance, then keep copying the changes.
3. Replicate the database. Small moves can use a backup and restore instead.
4. Pause saving for a few minutes, confirm that counts and checksums match, then change the web address.
5. Keep the old place for 7 days so that the move can be reversed. After new data is saved in the new place, going back means copying that data back first.

Settings come only from the environment, no files lie outside the storage service, and no supplier's identifiers appear in links or tables. Rehearse twice, and write down the point after which going back is no longer simple.

## Growth

| Part | Launch setup | How it grows |
| --- | --- | --- |
| Programs | One server, then two in two zones | More servers in the list of the edge |
| Database | On the same server. Then a primary with a synchronous standby | Larger machine, read copies |
| Files | S3-compatible store behind a CDN | No change needed |
| Calls | One relay | More relays by region |
| Recovery region | Backups, file copies and infrastructure code | Running database copy, if the 4-hour target must be shorter |

## Routine work

| How often | Work |
| --- | --- |
| Daily | Failed jobs, legal deadlines, payment differences, backup result |
| Weekly | Security updates, slow queries, spending, false matches |
| Monthly | Restore test, staff access review, duplicate sample, retention report |
| Quarterly | Failure drill, state rules, supplier review |
| Twice a year | Recovery region drill |
| Yearly | Independent security test, dark pattern audit, privacy assessment |

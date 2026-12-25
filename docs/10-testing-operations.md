# Testing and operations

How the product is tested, released and run. What was never tried on a real server is said where it stands.

## 1. Tests

| Type            | Covers                                                                     | When                                                    |
| --------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| Rule tests      | Prices, matching, state rules, deadlines, ranking                          | Every change                                            |
| Database tests  | Constraints, simultaneous edits, migrations up and back on real PostgreSQL | Every change                                            |
| Interface tests | Every request, role, limit and error                                       | Every change                                            |
| Supplier tests  | Success, delay, failure, repeat and wrong replies                          | Every change                                            |
| Browser tests   | Main journeys in Hindi and English, phone and desktop                      | Every change                                            |
| Failure tests   | Lost connection, closed browser, stopped server or worker                  | Every change for main journeys. Full set every release  |
| Speed tests | Times of the server on a filled database (`load/`) | Before each stage opens |
| Load tests | Expected traffic, twice that for an hour, and a jump to ten times | Before launch and after major changes |
| Security tests | Packages with known flaws, secrets in the history | Each run of the workflow. Independent test before launch and yearly |
| Accessibility   | WCAG 2.2 AA, keyboard and screen reader                                    | Automated on every change, by hand each release         |
| Recovery        | Database failover, restore and regional recovery                           | Restore monthly, region twice a year                    |

Tests are named by what they show. They do not carry requirement numbers.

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

## 2. Release steps

1. All checks pass and another person reviews the change. `deploy/release.sh pack` runs them again and packs only when they pass.
2. Database change is tested on a recent-size copy with invented data.
3. Release to staging and run the main journeys.
4. `deploy/release.sh release-<id>.tar.gz` changes one server after the other. Each leaves its turn, is tried, and comes back. A migration that takes something away is refused unless named.
5. If errors rise, run `deploy/roll-back.sh`. The database stays as it is, so the release before must work with it.
6. Record the version, person, time and result.

No release happens during an open serious incident, except its fix.

## 3. Alerts

| Alert                  | Limit to start with                                      | First action                         |
| ---------------------- | -------------------------------------------------------- | ------------------------------------ |
| Failed requests        | Over 1% for 5 minutes                                    | Stop release or roll back            |
| Slow search            | 95th percentile over 500 ms for 10 minutes               | Check database load and slow queries |
| Messages not delivered | Any waiting over 1 minute | Check the API's live connections and the database listener |
| Sign-in codes failing  | Under 90% delivered in 10 minutes                        | Switch SMS provider                  |
| Jobs waiting           | Oldest over 10 minutes                                   | Add workers, inspect failed jobs     |
| Standby behind         | Over 30 seconds on a read copy, or synchronous copy lost | Move reads. Page the database owner  |
| Backup missing         | Any                                                      | Take one now, then find the cause    |
| Legal deadline         | 75% of time used                                         | Alert senior reviewer                |
| Disk or connection use | Over 80%                                                 | Increase capacity                    |
| Spending               | 50%, 80% and 100% of limit                               | Slow media work, review              |

The worker already sends one message an hour at most to `ALERT_CONTACT` for failed or stuck jobs, notices that could not be sent, late complaints, orders or incident reports near their time, and a backup older than 26 hours. The other limits need a monitoring program that reads `/metrics`.

## 4. Runbooks

### Backup

1. Run `manage backup-keys` on a computer that is not the server. Put `BACKUP_PUBLIC_KEY` on the server. Two people keep `BACKUP_PRIVATE_KEY` offline. Without it no backup can be opened.
2. Point `BACKUP_DIR` to another disk or a mounted remote folder.
3. Run `manage backup` each night. `deploy/` has a timer for it.
4. Each month restore the newest backup on another machine and note the time it took.
5. One backup runs at a time. While it runs, removed files are only set aside, and are deleted when it ends.
6. The result, size and time are in the `system_run` row `backup`. "files missing" means the database names files that are not stored; the backup's log lists them.

### Restore from our own backup

The commands are in the [deploy folder](../deploy/README.md#restore-on-another-machine).

1. Create an empty database with a UTF-8 locale and an empty files folder. Never use the live ones.
2. Set `BACKUP_DIR`, `BACKUP_PRIVATE_KEY`, `FILES_DIR` and `OWNER_DATABASE_URL`, then run `manage restore`. Add a backup's name to choose an older one.
3. It stops if a count, hash or key is wrong. After a stop, run the same command again. At the end it deletes again every account that was deleted after the backup.
4. The API and worker need the same `DATA_KEY`, `HASH_KEY` and old keys as before. Keep them with the private key, away from the server.
5. Remove `BACKUP_PRIVATE_KEY` from the machine. Start the programs only after the restore has finished.

### Change the data key

1. Move the present `DATA_KEY` to `DATA_KEYS_OLD` and set a new one. Do the same with `HASH_KEY` and `HASH_KEYS_OLD`. Restart the API and worker.
2. Take a backup, then run `manage rotate`. Run it again until all four numbers are 0.
3. Empty `DATA_KEYS_OLD`. Keep the old key offline for `BACKUP_DAYS`, because older backups still need it.
4. Keep `HASH_KEYS_OLD` while owners still have broker requests to answer.

### Legal order

1. A reviewer records it under Legal orders with the time it arrived. Records of the people named are kept from then on.
2. Ask the lawyer if the authority, the demand or the time is unclear.
3. Remove the item, give the information or refuse, and write what was done. An account is suspended only through the step that needs two people.
4. Another reviewer ends the hold when the lawyer agrees.

### Data incident

Follow the times in section 4 of [privacy and security](09-privacy-security.md). An administrator opens the incident, lists the people, writes the message in both languages and sends it. The page does not report to CERT-In or the Board.

### Scanner down

Uploads wait and nothing is let through. Restart ClamAV. Waiting files are checked again by themselves.

### Database primary fails

1. Confirm the standby has taken over. The host does this automatically.
2. Check that the API and workers reconnected, and that saving works.
3. Compare the last confirmed actions with the database.
4. Rebuild the missing standby before closing the incident.

### Restore after deletion or corruption

1. Pause the damaging program or feature, not the whole site if avoidable.
2. Restore to a new database at the minute before the damage. Never restore over the live one.
3. Compare and copy back only the affected rows.
4. Apply the deletion list again.
5. Check rule tests and counts, then reopen.

### Recovery region

1. Incident lead decides. Block saving in the old region if it is still reachable.
2. Restore the database and confirm file copies.
3. Start programs from infrastructure code, with the same versions.
4. Run main journeys, then change the web address.
5. Tell users the time range that may be missing.
6. Return only after a planned copy back.

### Moving to another provider

Follow section 13 of the [architecture](04-architecture.md). Rehearse twice, measure the pause, and keep a written point after which going back is no longer simple.

### Supplier outage

Confirm on the supplier's status page and our own measurements, switch if a second one exists, show the prepared notice, and let queued work continue afterwards. Never bypass a safety check.

## 5. Routine work

| How often    | Work                                                                  |
| ------------ | --------------------------------------------------------------------- |
| Daily        | Failed jobs, legal deadlines, payment differences, backup result      |
| Weekly       | Security updates, slow queries, spending, false matches               |
| Monthly      | Restore test, staff access review, duplicate sample, retention report |
| Quarterly    | Failure drill, state rules, supplier review                           |
| Twice a year | Recovery region drill                                                 |
| Yearly       | Independent security test, dark pattern audit, privacy assessment     |

## 6. What can be proven now

| Now, on one machine                     | Needs real hosting                                  |
| --------------------------------------- | --------------------------------------------------- |
| All features, rules and permissions     | Failover between zones                              |
| Program crashes and restarts            | Recovery in a second region                         |
| Database crash recovery and restore     | Internet speed, CDN and firewall                    |
| Simulated supplier failures             | Real SMS, identity, telephony and payment behaviour |
| Search and page speed on local hardware | Ten times traffic at production size                |

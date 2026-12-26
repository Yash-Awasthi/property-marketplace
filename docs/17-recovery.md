# Recovery

What to do when something is lost. Targets: at most five minutes of data and four hours of time for a whole region, under two minutes for a server or a zone ([architecture](04-architecture.md)).

## Before you touch anything

1. Write down the time now, and the time the fault began. Use India time and say so.
2. Never restore over a database or a folder that holds data. Always use a new, empty one.
3. If the damage is still going on, stop its cause first: the program, the worker, or saving as a whole.
4. Tell the second person. Deleting, switching the public address and choosing a minute are decisions for two.

## Kept away from every server

Without these a copy is useless. Two people hold them, in two places.

- `BACKUP_PRIVATE_KEY`
- The passphrase of the [database log copy](../deploy/database-log-copy.md)
- `DATA_KEY`, `HASH_KEY` and the old keys
- The sign-ins to the second region's storage, the hosting account and the domain
- A current `site.env`, `web.env` and `owner.env`

## Which case

| What happened | Go to | Data lost |
| --- | --- | --- |
| An application or relay server is gone | [A server](#a-server) | none |
| A database server or a whole zone is gone | [A database server or a zone](#a-database-server-or-a-zone) | none |
| The region is gone | [The region](#the-region) | up to 5 minutes |
| A file is gone or damaged | [A file](#a-file) | none within 35 days |
| Rows or a table were deleted or spoilt | [A wrong deletion](#a-wrong-deletion) | none of the rows that were there |
| A release changed the data wrongly | [A bad migration](#a-bad-migration) | depends on the choice |
| Somebody has a key or a password | [A stolen key](#a-stolen-key) | none |

## A server

The edges stop sending to it by themselves. Calls go to the other relay.

1. Check the site: open it, sign in, save something.
2. If it was app1, on app2 mount the backup folder and run `systemctl enable --now marketplace-backup.timer`.
3. Set up a new one as in [the server files](../deploy/README.md), in the same zone, and add it as in [servers](../deploy/servers/README.md#adding-a-third-server).

## A database server or a zone

The standby takes over by itself and `db.internal` follows. Nothing confirmed is lost.

1. Check that saving works and that the log copy goes on: `sudo -u postgres pgbackrest --stanza=marketplace check` on the new primary.
2. Build a new standby before you close the incident. Until then there is one copy less.
3. For a zone, also do the steps of [a server](#a-server) for app1 or app2.

If there is no standby either, bring the database back as in [the region](#the-region), step 3.

## The region

A person decides this. Start the clock.

1. If anything of the old region still answers, stop saving there: stop the services on app1 and app2 and both database servers. Two live databases are worse than an outage.
2. In the second region, set up servers as in the server files, from the program kept beside the backups. Do not start the services yet.
3. On the new, empty database server, install PostgreSQL 18 and pgBackRest and copy `/etc/pgbackrest.conf` from the safe place. In `/etc/postgresql/18/main/postgresql.conf` set `max_connections` no lower than before (200), and leave `synchronous_standby_names` empty, or nothing can be saved. Then:

   ```sh
   sudo systemctl stop postgresql@18-main
   sudo -u postgres find /var/lib/postgresql/18/main -mindepth 1 -delete
   sudo -u postgres pgbackrest --stanza=marketplace restore
   sudo systemctl start postgresql@18-main
   ```

   This brings it to the last piece of log that was copied. It is ready when `psql -c "select pg_is_in_recovery()"` says `f`. Before any restart, note `select pg_last_xact_replay_timestamp();`. Roles and passwords come with the data.

4. In `site.env`, point the `STORE_` lines at the copy buckets, `BACKUP_DIR` at the backup folder of this region and the database lines at the new server.
5. Run [the check](#the-check-after-a-recovery). Do not go on until you have read its answer. If it says "permission denied to set parameter", run `sudo -u postgres psql -c "grant set on parameter session_replication_role to OWNER"` with the name of the owner, and start it again.
6. Run `manage migrate`, build the website, start the services, try the main journeys, then move the web address.
7. Tell people which minutes may be missing. Compare payments with the payment supplier's list. Some messages may be sent a second time.
8. Redo what staff did in the missing minutes: suspensions, take-downs, legal orders.
9. The same day: a new log copy and file copy in another region, and a standby.

Going back to the old region is a planned move, never a switch back.

## A file

Within 35 days the store still has every earlier version.

1. In the store's console, open the bucket (public pictures under `public/`, everything else in the private one) and find the key.
2. If it was deleted, remove the delete marker. If it was overwritten or damaged, copy the earlier version over it.
3. If the main bucket has lost it too, copy it from the bucket in the second region.
4. Do not bring back a file that a person asked to have erased.

A server without the shared store has only the nightly backup: [restore it on another machine](../deploy/README.md#restore-on-another-machine) and copy the one file from its files folder.

## A wrong deletion

Bring a copy of the database back to the minute before, somewhere else, and copy only what is missing into the live one. The site stays open.

1. Find the minute, in the request logs, the worker's journal or `audit_event`. When unsure, take an earlier one.
2. On a spare, empty server with no way to the internet's mail and SMS suppliers, and with the read-only storage key in `/etc/pgbackrest.conf`:

   ```sh
   sudo systemctl stop postgresql@18-main
   sudo -u postgres find /var/lib/postgresql/18/main -mindepth 1 -delete
   sudo -u postgres pgbackrest --stanza=marketplace --type=time "--target=2027-01-05 14:31:00+05:30" --target-action=promote --archive-mode=off restore
   sudo systemctl start postgresql@18-main
   ```

   Change the time. Set `max_connections` as above. Never start the API or a worker against this copy.

3. Look at it. Is what you miss there? If not, delete its data folder and try an earlier minute.
4. Copy the missing rows out, naming the columns (not the generated ones), parents before children:

   ```
   \copy (select id, ... from offer where ...) to 'offer.csv' csv
   ```

5. Load them into the live database as the owner, in one transaction, starting with `set local session_replication_role = replica;` so that history is not written twice. Check the counts before `commit`.
6. Never copy back an account that is named in the folder `deleted` of the backups.
7. Remove the spare copy.

## A bad migration

`release.sh` refuses a migration that drops, renames, deletes or rewrites rows, replaces a function or runs a `do` block, unless somebody allowed it by hand.

1. `deploy/roll-back.sh` brings back the program. The database stays as it is.
2. If the data is right and only the program was wrong, you are done.
3. If some rows or a column are spoilt, do [a wrong deletion](#a-wrong-deletion) with the minute before the migration: `select name, applied_at from schema_migration order by applied_at desc limit 5;`
4. Only if the whole database is unusable: stop all services, restore that minute on a new server and use it instead. Everything saved since is lost, so two people decide. Then run the check below, run the old release, and set up the copy and the standby again.

Never edit a migration that has run. Repair with a new one.

## A stolen key

Change it, then look at what was done with it.

| Stolen | Do |
| --- | --- |
| `DATA_KEY` or `HASH_KEY` | [Change the data key](10-testing-operations.md#change-the-data-key) |
| `BACKUP_PRIVATE_KEY` | `manage backup-keys`, put the new public key on the server, take a backup. Guard the old backups: the stolen key opens them until they are gone after 35 days |
| Passphrase of the log copy | A new bucket and passphrase, `stanza-create`, a full backup. Lock down the old bucket |
| Storage key | Replace it at the supplier and in `site.env` or `/etc/pgbackrest.conf`, restart. Locked versions cannot have been removed |
| Database password | `alter role ... password`, change `site.env` or `owner.env`, restart |
| Another secret in `site.env` | Make a new one, restart |
| SSH key, or a server taken over | Cut it off, build a new one, change every secret it held, end all sign-ins: `update session set revoked_at = now() where revoked_at is null;` |

Then follow [data incident](10-testing-operations.md#data-incident): the reporting times are short.

## The check after a recovery

Run it once on the recovered database, before any service starts. It deletes again the accounts whose owners left after the chosen minute, and names files that the database expects and the store does not have.

```sh
sudo systemd-run --pty --uid=marketplace-backup --gid=marketplace --working-directory=/srv/marketplace/apps/server \
  -p EnvironmentFile=/etc/marketplace/site.env -p EnvironmentFile=/etc/marketplace/owner.env \
  /usr/bin/node src/recovered.ts
```

With secrets in systemd's store, add `-p LoadCredentialEncrypted=marketplace.secrets:/etc/credstore.encrypted/marketplace.secrets`.

The list of deleted accounts is written once a minute, so a deletion from the last minutes before a loss may be missing. Ask support for requests from that time.

## How to know it is complete

All of these, not some:

- `pg_is_in_recovery()` is `f`, and the last change replayed is within five minutes of the fault (or just before the minute you chose).
- The check ends with `Files missing: 0`, or every named file is explained.
- `select count(*) from account;` and the same for `offer`, `document`, `message` and `audit_event` are what you expect from before.
- `select max(applied_at), count(*) from schema_migration;` fits the release you run.
- A sign-in, a search, opening a paper and saving a change all work.

For a restore of a nightly backup, `manage restore` counts every table itself and ends with "Every check passed".

## Trying it

A recovery that was never tried does not count.

- Every month: restore the newest nightly backup on another machine ([commands](../deploy/README.md#restore-on-another-machine)).
- Every month: bring a chosen minute back on a spare server, as in [a wrong deletion](#a-wrong-deletion), and run the check there with `BACKUP_DIR` mounted read-only from a copy. Before you start, save a row, note the minute, delete it. The trial passes when the row is back.
- Twice a year: the whole region, to the point of signing in.

Write each trial in this table: how long from the start until the check was clean, and how old the last change replayed was.

| Date | Trial | Time taken | Data lost | By |
| --- | --- | --- | --- | --- |
| 25 Dec 2026 | Chosen minute, empty database, on a developer's computer, PostgreSQL's own archive instead of pgBackRest | under 1 minute | none before the chosen minute | |

No trial on real servers has been made yet. The four hours and the five minutes are not proven.

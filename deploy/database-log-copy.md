# Copy of the database log in a second region

The nightly backup can lose a day. This copy loses at most five minutes: every finished piece of the database log goes to a second region in India as it is written, beside a base copy that is taken every night. With both, the database can be brought back to any minute of the last 35 days.

It uses [pgBackRest](https://pgbackrest.org), which is free. None of this has been run. Try it on test servers and replace every example name. With a managed database, use the supplier's own recovery to a chosen minute and its copy to a second region instead, check the same points (five minutes, 35 days, cannot be deleted from the main servers), and keep the alarm below.

## The bucket

In the second region (the site is in one, this is another, both in India):

- Versioning on, and object lock with a default of 35 days in compliance mode. Nobody can remove a version before that, not even the owner of the account.
- A rule that removes versions 35 days after they stopped being the current one.
- A key for the database servers that may list, read, write and delete, and may **not** delete a version, change the lock, the rules or the versioning, or delete the bucket. Its "delete" then only hides a file.
- A second key that may only list and read, for trial restores.
- The owner's sign-in to this account is kept by two people, with a second factor, and is on no server.

## Both database servers

```sh
sudo apt install pgbackrest
sudo install -d -o postgres -g postgres -m 750 /var/spool/pgbackrest
```

`/etc/pgbackrest.conf`, owner `root:postgres`, mode 640:

```ini
[global]
repo1-type=s3
repo1-s3-endpoint=s3.ap-south-2.example.com
repo1-s3-region=ap-south-2
repo1-s3-bucket=marketplace-database
repo1-s3-key=...
repo1-s3-key-secret=...
repo1-path=/pgbackrest
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=...
repo1-retention-full-type=time
repo1-retention-full=35
compress-type=zst
process-max=2
archive-async=y
spool-path=/var/spool/pgbackrest
start-fast=y

[marketplace]
pg1-path=/var/lib/postgresql/18/main
```

The passphrase (`repo1-cipher-pass`, made with `openssl rand -base64 48`) is also kept offline with `BACKUP_PRIVATE_KEY`. Without it the copy cannot be read. Never set `archive-push-queue-max`: it throws log away when the other region cannot be reached.

In `postgresql.conf` of both, then restart one after the other:

```ini
archive_mode = on
archive_command = 'pgbackrest --stanza=marketplace archive-push %p'
archive_timeout = 60
```

`archive_timeout` sends a half full piece after a minute, so a quiet night loses no more than a busy day. Only the primary sends. After a failover the other one goes on by itself, in the same place.

## First time and every night

On the primary:

```sh
sudo -u postgres pgbackrest --stanza=marketplace stanza-create
sudo -u postgres pgbackrest --stanza=marketplace check
sudo -u postgres pgbackrest --stanza=marketplace --type=full backup
```

`/etc/cron.d/marketplace-database-copy` on both, so that whichever is primary does it:

```
0 1 * * 0    postgres  psql -Atc 'select pg_is_in_recovery()' | grep -qx f && pgbackrest --stanza=marketplace --type=full backup
0 1 * * 1-6  postgres  psql -Atc 'select pg_is_in_recovery()' | grep -qx f && pgbackrest --stanza=marketplace --type=diff backup
```

## The alarm

The copy is late when a finished piece of the log still waits after three minutes. Ask the primary every minute, from the figure collector, with a login in the role `pg_monitor`. Anything but 0, or no answer, pages a person:

```sql
select count(*) from pg_ls_archive_statusdir()
where name like '%.ready' and modification < now() - interval '3 minutes';
```

While it is late, the disk of the primary fills with waiting log. Fix the cause the same day.

## Files

Files are copied by the file store itself, so that the main servers hold no key to the copy.

- Turn on replication from both buckets to two buckets in the second region, **including delete markers**, and versioning on all four.
- Lock the two copy buckets for 35 days and remove versions 35 days after they stopped being current, here and in the main buckets. A file that a person had erased is then gone everywhere after 35 days, and a wrong deletion can be undone until then.
- Watch the supplier's figure for replication delay, with an alarm at five minutes.

A supplier without replication does not meet the five minutes for files; choose another. A single server that keeps files in `FILES_DIR` has only the nightly backup for them.

## The nightly backup stays

`marketplace-backup.timer` goes on. Its folder, with the list of deleted accounts, has to be in the second region too: mount it from there, or replicate it in the same way. The list is what keeps people who left from coming back after a recovery.

`BACKUP_DAYS` keeps the daily ones for 35 days. Monthly copies are kept only when the lawyer has said for how long. Then add a second backup unit, run monthly, with its own `BACKUP_DIR` and `BACKUP_DAYS` set to that time.

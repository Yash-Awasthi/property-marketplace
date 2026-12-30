# Server files

The whole site on one machine, in containers, is in [containers/README.md](containers/README.md). What follows is the way with systemd, for one server or several.

For Linux servers with Debian 13 or Ubuntu 24.04 (systemd 254 or newer). They have not been run anywhere yet. Try them on a test server first and replace every `example.in`. How many servers, where they stand and which ports they use is in [servers/README.md](servers/README.md).

| File | Goes to |
| --- | --- |
| `site.env.example` | `/etc/marketplace/site.env`, readable only by root |
| `marketplace-api@.service`, `marketplace-worker.service`, `marketplace-media.service`, `marketplace-web.service` | `/etc/systemd/system/` |
| `marketplace-backup.service`, `marketplace-backup.timer` | `/etc/systemd/system/` (timer on the first server only) |
| `marketplace-map.service`, `marketplace-map.timer` | `/etc/systemd/system/` on every server with our own map |
| `Caddyfile` | `/etc/caddy/Caddyfile` |
| `servers/limits.caddy` | `/etc/caddy/limits.caddy`, only with the module below |
| `pgbouncer.ini` | `/etc/pgbouncer/pgbouncer.ini` |
| `clamd.conf` | added to `/etc/clamav/clamd.conf` |
| `turnserver.conf` | `/etc/turnserver.conf` |

## Order for a new server

1. Install Node.js 26, pnpm, the PostgreSQL 18 client, PgBouncer, Caddy, ClamAV, coturn and curl. Create the user `marketplace` and the folders `/var/lib/marketplace`, `/var/log/marketplace`, `/srv/releases`, `/srv/static` and `/srv/drain`, and [the user of the backup](#the-user-of-the-backup). Unpack the release package into `/srv/marketplace`.
2. On the database: a UTF-8 locale and an owner. An owner that is not a superuser needs two rights, given by the administrator of the database: `grant set on parameter session_replication_role to OWNER;` for a restore and [the check after a recovery](../docs/operations/recovery.md#the-check-after-a-recovery), and `grant pg_read_all_stats to OWNER;` for the wait until read copies have a change. `manage migrate` and the backup say when one is missing. After the first migration, the logins `api` and `worker` in the roles `marketplace_app` and `marketplace_worker`, each with the two limits in servers/README.md.
3. Fill `site.env`, `/etc/marketplace/web.env` (root only, mode 600) and `/etc/marketplace/owner.env`. `web.env` has `SITE_URL`, `SITE_NAME`, `SMS_PROVIDER`, `EMAIL_PROVIDER`, `WHATSAPP_PROVIDER`, `MAP_SUPPLIER`, `MAP_KEY`, the two `STORE_` addresses, `REFRESH_SECRET` and `PAGE_POLICY`, with quotes around a value that has spaces. `manage keys` prints the secret keys. Run `manage backup-keys` on another computer and bring only the public key to the server.
4. `pnpm install --frozen-lockfile`, `manage migrate`, once `manage prepare` for the starting places and rules, then build the website with `web.env` set. `manage sms-texts` prints what has to be registered with the SMS sender. With an https address the build stops while a legal text is a draft. Copy `apps/web/dist/client/_astro/.` to `/srv/static/`.
5. Write `/etc/caddy/site.env` with `PRIVATE_ADDRESS` and `GATES`, and load it with `systemctl edit caddy`: `[Service]` and `EnvironmentFile=/etc/caddy/site.env`.
6. `systemctl enable --now marketplace-api@4320 marketplace-api@4321 marketplace-worker marketplace-media marketplace-web`, and the backup timer on the first server. Take one backup by hand and restore it on another machine before real people use the site.
7. Sign in once and make the first administrator with `manage admin`.

The database owner's address is only in `owner.env`, in the backup service, in the migration of a release and in a person's own shell. The API, workers and website never get it.

## The user of the backup

### Our own map

The map of India is one file of about 5.5 GB in `/srv/map`, which belongs to `marketplace`. It is not in the repository. A visitor gets only the small parts in view.

1. Install the program `pmtiles` from [its releases](https://github.com/protomaps/go-pmtiles/releases) in `/usr/local/bin`.
2. Copy `fonts`, `sprites` and `lines` to `/srv/map` (the README of the project says how they are made).
3. Run `systemctl start marketplace-map` for the first map, then `systemctl enable --now marketplace-map.timer`. It gets a new map each month, checks it and keeps the last one as `india.previous.pmtiles`. The disk needs room for three.
4. Only after the lawyer has confirmed the pictures of the border: set `MAP_SUPPLIER=own` and `MAP_KEY=/map` and build the site again. Until then the pages show lists.

New streets come from OpenStreetMap. What is missing there can be added by anybody at openstreetmap.org and is on our map after the next month. Names of colonies also come from our own list of places, at once.

The backup and the migrations run as `marketplace-backup`, because a program can read the settings of every other program of the same user. It shares the group `marketplace`, so each reads and removes files that the other made:

```sh
sudo useradd --system --gid marketplace --no-create-home --shell /usr/sbin/nologin marketplace-backup
sudo chown marketplace-backup:marketplace /mnt/backup/marketplace
sudo chgrp -R marketplace /var/lib/marketplace /mnt/backup/marketplace
sudo chmod -R g+rwX,o= /var/lib/marketplace /mnt/backup/marketplace
sudo find /var/lib/marketplace /mnt/backup/marketplace -type d -exec chmod g+s {} +
sudo chown root:root /etc/marketplace/owner.env && sudo chmod 600 /etc/marketplace/owner.env
```

Try it with `systemctl start marketplace-backup`, and see that `sudo -u marketplace cat /etc/marketplace/owner.env` is refused.

## Secrets

Secret lines of `site.env` (database addresses, keys, passwords, tokens) can lie encrypted in systemd's own store instead. Write them into a file that stays in memory, then:

```sh
sudo systemd-creds encrypt --name=marketplace.secrets /run/secrets.tmp /etc/credstore.encrypted/marketplace.secrets
sudo shred -u /run/secrets.tmp
```

The API, both workers and the backup get them at their start, and they win over `site.env`. The encrypted file opens on this server only, so keep the keys in the company's own safe place too.

## Limits at the edge

The API limits reading by itself, for each address and account, on all servers together. The edge can also limit each address and known robots, with more for search engines. That needs Caddy built with one extra module:

```sh
xcaddy build --with github.com/mholt/caddy-ratelimit@v0.1.0
```

Then copy `servers/limits.caddy` to `/etc/caddy/limits.caddy`. Without the module leave that file out; the rest of the `Caddyfile` works with the plain Caddy.

## Release and way back

From a computer with SSH to every server as root:

```sh
deploy/release.sh pack                                    # in a clean checkout: all checks, one package
export SERVERS="root@10.0.1.11 root@10.0.1.12"            # the first one builds, migrates and backs up
deploy/release.sh release-<id>.tar.gz
deploy/roll-back.sh                                       # back to the release before
```

It checks each server, asks for a backup younger than a day, builds once, refuses a migration that drops, renames, changes a type, adds a rule or trigger the running program may break or takes a right away (`ALLOW_CHANGE="021_name.sql"` lets a named file through), then takes one server after the other out of turn, swaps, tries it and puts it back. At the first problem it stops and leaves that server out of turn. The database is never taken back. Try `roll-back.sh` with every release on the test servers. After a release, watch the figures for 30 minutes.

## Restore on another machine

You need the backup folder (or a copy of it), `BACKUP_PRIVATE_KEY`, and the site's `DATA_KEY`, `HASH_KEY` and old keys.

1. Install what step 1 of the order above names, and create the user `marketplace`.
2. Unpack the program that is kept beside the backups, and install its packages:

   ```sh
   sudo tar -xzf /mnt/backup/marketplace/program.tar.gz -C /srv
   cd /srv/marketplace && sudo pnpm install --frozen-lockfile
   ```

3. Create an empty database and its owner. Never use the live one.

   ```sh
   sudo -u postgres createuser --createrole --pwprompt owner
   sudo -u postgres psql -c "grant set on parameter session_replication_role to owner"
   sudo -u postgres createdb --owner=owner --encoding=UTF8 --locale=C.UTF-8 --template=template0 marketplace
   ```

4. Fill `/etc/marketplace/site.env` as for a new server, with the same keys. `FILES_DIR` must be empty or missing, and its parent folder writable by `marketplace`. `BACKUP_DIR` is the backup folder, readable by `marketplace` and, as on the server, not on the same disk as the files.
5. Put the two secrets in a file only root can read, one line each: `OWNER_DATABASE_URL=postgres://owner:PASSWORD@localhost:5432/marketplace` and `BACKUP_PRIVATE_KEY=...`.

   ```sh
   sudo install -m 600 /dev/null /root/restore.env
   sudo nano /root/restore.env
   ```

6. Run the restore. To choose an older backup, add its name, as listed in the folder `runs` of the backup folder, at the end.

   ```sh
   sudo systemd-run --pty --uid=marketplace --working-directory=/srv/marketplace/apps/server \
     -p EnvironmentFile=/etc/marketplace/site.env -p EnvironmentFile=/root/restore.env \
     /usr/bin/node src/manage.ts restore
   ```

7. If it stops, for any reason, run the same command again. It goes on after the last finished step. A different backup needs a new, empty database and files folder.
8. It ends with "Every check passed" and the number of accounts it deleted again. A line "Named in the database but not in the backup" names a file that was already lost when the backup was made. Note these.
9. Remove the secrets: `sudo shred -u /root/restore.env`.
10. Only now create the logins `api` and `worker`, run `manage migrate`, build the website and start the services, as in the order above.

## Page policy

A page may run only our own scripts, and those written into it only when their hash was named at the build (`apps/web/src/middleware.ts`). Set `PAGE_POLICY=report` in `web.env` for the first release: browsers then only report what they would refuse. Read the reports with

```sh
journalctl -u marketplace-web --since -7d | grep "page policy broken"
```

After seven days without a line from our own pages, take the setting out and restart the website. Putting it back is the way back.

# Server files

Examples for one Linux server with Debian or Ubuntu. They have not been run anywhere yet. Try them on a test server first and replace every `example.in`.

| File | Goes to |
| --- | --- |
| `site.env.example` | `/etc/marketplace/site.env`, readable only by root |
| `marketplace-api.service`, `marketplace-worker.service`, `marketplace-web.service` | `/etc/systemd/system/` |
| `marketplace-backup.service`, `marketplace-backup.timer` | `/etc/systemd/system/` |
| `Caddyfile` | `/etc/caddy/Caddyfile` |
| `clamd.conf` | added to `/etc/clamav/clamd.conf` |
| `turnserver.conf` | `/etc/turnserver.conf` |

## Order

1. Install Node.js 26, pnpm, PostgreSQL 18, Caddy, ClamAV and coturn. Create the user `marketplace` and put the code in `/srv/marketplace`.
2. Create the database with a UTF-8 locale and an owner. Create the logins `api` and `worker` in the roles `marketplace_app` and `marketplace_worker` after the first migration.
3. Fill `site.env`. `manage keys` prints the secret keys. Run `manage backup-keys` on another computer and bring only the public key to the server.
4. Run `manage migrate`, then build the website with `API_URL`, `SITE_URL` and `SITE_NAME` set. With an https address the build stops while a legal text is a draft.
5. Start the services and the backup timer. Take one backup by hand and restore it on another machine before real people use the site.
6. Sign in once and make the first administrator with `manage admin`.

The database owner's address is only in the backup service and in a person's own shell. The API, worker and website never get it.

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

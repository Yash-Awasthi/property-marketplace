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

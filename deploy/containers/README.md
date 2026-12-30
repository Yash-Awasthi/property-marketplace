# Containers

The whole site on one machine: database, API, both workers, website, scanner and the public edge. The same two images run later in Kubernetes. The other way, with systemd and several servers, is in [../README.md](../README.md).

Tried on 30 December 2026 with Docker 29 in Ubuntu 24.04, with test settings and local files: all migrations, pages through the edge, and one backup. It has not run on a server, nor with a real file store or certificate. Idle, everything together took about 0.9 GB of memory, half of it the scanner. The database has the settings of a new installation, so set at least `shared_buffers` before real use.

## First start

1. Make the folder `settings` here. Git ignores it. It holds three files:

   | File | Content |
   | --- | --- |
   | `site.env` | From [../site.env.example](../site.env.example), without `DATABASE_URL`, `WORKER_DATABASE_URL`, `FILES_DIR`, `LOG_DIR`, `CLAMAV`, `WEB_ADDRESS` and `BACKUP_DIR`: `compose.yml` and the image set these |
   | `web.env` | As in step 3 of [../README.md](../README.md#order-for-a-new-server) |
   | `compose.env` | `OWNER_PASSWORD`, `API_PASSWORD`, `WORKER_PASSWORD` (letters and digits only, because they stand in an address), `SITE_ADDRESS` (the name of the site without `https://`), `SITE_URL`, `SITE_NAME`, `BUILD_ID`, `BACKUP_FOLDER` (another disk, owned by user 1000), and the map and store addresses that the website needs at its build |

2. The keys: `docker run --rm -e NODE_ENV=development marketplace-server:local node src/manage.ts keys`, and the same with `backup-keys` on another computer.
3. In this folder:

   ```sh
   docker compose --env-file settings/compose.env build
   docker compose --env-file settings/compose.env up -d
   docker compose --env-file settings/compose.env run --rm migrate node src/manage.ts prepare
   docker compose --env-file settings/compose.env run --rm migrate node src/manage.ts admin <mobile number or email>
   ```

4. The backup each night, from the clock of the machine:

   ```sh
   docker compose --env-file settings/compose.env run --rm backup
   ```

   Until the first one has run, the worker says that `/backup` is not a backup folder.

## A new version

`build` with a new `BUILD_ID`, then `up -d`. The migration runs first, and the API starts when it is done. The site is away for some seconds. With `MAINTENANCE=on` in `web.env` it says so. To go back, start again with the former `BUILD_ID`, if no migration removed anything.

## A trial without real services

With `NODE_ENV=development` and `DEV_INBOX=on` in `site.env`, and without the `STORE_` and `EDGE_` lines, files stay on the machine and codes go to the log. Never put that on the open internet: anyone could read the codes.

## Figures and boards

Put `METRICS_TOKEN` of `site.env` alone into `settings/metrics-token.txt`, and `GRAFANA_PASSWORD` into `compose.env`. Then:

```sh
docker compose --env-file settings/compose.env --profile watch up -d
```

Grafana answers at `127.0.0.1:3000` of the machine only, so open it through `ssh -L 3000:127.0.0.1:3000`. The boards are the files in [../grafana/boards](../grafana/boards). A change made in the browser is not kept: export it into the file. Prometheus loads [../alerts.yml](../alerts.yml) and shows what is wrong, but sends nothing. The clock of the site sends the alarms.

## What is different from the servers

- There is no PgBouncer. One API and two workers open few connections. Add it with the second copy of the API.
- Video and voice calls need a relay (coturn) with open ports, so it stays outside.
- Figures are read inside the network of the containers, at `http://api:4320/metrics`.

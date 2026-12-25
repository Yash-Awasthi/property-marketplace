# Servers

Where each program runs and who may talk to whom. Nothing here is bought or built yet. The suppliers and the price are the owner's choice.

## What stands where

Everything is in one region in India, spread over two of its zones.

The smallest form, for the pilot of 200 people: the same servers with app1 and app2 at 4 cores and 8 GB, db1 and db2 at 4 cores and 16 GB, and one relay. No read copy: `READ_DATABASE_URL` stays empty. These sizes are to be measured and not believed.

For growth:

| Server | Zone | Size to start with | Runs |
| --- | --- | --- | --- |
| app1 | A | 8 cores, 16 GB, 100 GB disk | Caddy, two API processes, website, both workers, PgBouncer, ClamAV; the backup timer |
| app2 | B | the same | the same, without the backup timer |
| db1 | A | 8 cores, 32 GB, fast disk | PostgreSQL 18, primary |
| db2 | B | the same | PostgreSQL 18, standby |
| relay1, relay2 | A, B | 2 cores, 4 GB, much traffic | coturn |

The sizes are a first guess. The load test decides them before a stage opens.

Also needed, from a supplier or run by us:

- One public address that moves to the other application server when one is gone, or the supplier's load balancer in front of both. With a load balancer, add its addresses to Caddy's `trusted_proxies`, or every visitor looks the same. Also set `PROXY_HOPS=2` in `site.env`: the balancer is one more step before the API.
- The file store (`STORE_` lines). With two application servers it is a must: files on one server's disk are not seen by the other.
- A backup folder that is not on any of these disks, mounted at the same path on every server that runs the worker: app1 and app2. The worker writes the deleted accounts there, and only into a folder that holds `runs`, which the first backup makes. After mounting it again, restart the worker.
- The TLS certificate on both edges. Caddy makes it by itself on the server that holds the public address. Give both Caddys one shared certificate storage, or the second one needs some time after it takes over.

## Database

- The standby confirms each commit before the program hears of it (`synchronous_standby_names`), so no confirmed data is lost with a server or a zone. While the standby is away the primary waits, unless the failover tool drops it from that list. Use the supplier's managed database, or a failover tool that does both.
- The standby takes over by itself in under 2 minutes. `db.internal` always points at the primary, and the certificate of both databases carries that name.
- `max_connections = 200`.
- The loss of the whole region needs a copy of the change log in a second region, at most 5 minutes behind. The daily backup does not give that. [database-log-copy.md](../database-log-copy.md) says how to set it up.
- Each program login carries its own limits, because PgBouncer does not pass them on:

```sql
alter role api set statement_timeout = '10s';
alter role api set idle_in_transaction_session_timeout = '15s';
alter role worker set statement_timeout = '10s';
alter role worker set idle_in_transaction_session_timeout = '15s';
```

## What goes through PgBouncer

PgBouncer lends a connection for one transaction only. The queries of the program work that way: settings are set for one transaction (`set local`, `set_config(..., true)`) and locks are released with it. These need a direct connection:

| What | Why | Address used |
| --- | --- | --- |
| Live events (`LISTEN`) | The listening would stay on a connection that is lent to others | `DATABASE_URL` |
| Job queue (pg-boss) | Kept direct, with its own few connections | `DATABASE_URL`, `WORKER_DATABASE_URL` |
| Migration, backup, restore, key rotation | Locks held for a whole session, and the owner is not in PgBouncer | `OWNER_DATABASE_URL` |
| Connection options such as `statement_timeout` | Ignored by PgBouncer | set on the logins, above |

The program names no prepared statements.

## Who talks to whom

Everything not in this table is closed. Only ports 80, 443 and the relay's ports are open to the internet. SSH is open to the company's own network only.

| From | To | Port | For |
| --- | --- | --- | --- |
| Everyone | app1, app2 | 80, 443 | the site |
| app1, app2 | app1, app2 | 8080 | the edge to each server's gate |
| Figure collector | app1, app2 | 9100 | `/api/4320`, `/api/4321`, with `METRICS_TOKEN` |
| app1, app2 | database | 5432 | with TLS |
| db1 | db2, and back | 5432 | copying to the standby |
| app1, app2 | file store, edge, SMS, email, map suppliers | 443, 465 | outgoing |
| Callers | relay1, relay2 | 3478, 5349, 49152 to 65535 | calls |
| Release computer | app1, app2 | 22 | `release.sh` |

Inside one application server, on 127.0.0.1 only: website 4311, API 4320 and 4321, the website's way to the API 4300, PgBouncer 6432, ClamAV 3310.

## Adding a third server

1. Set it up as in [../README.md](../README.md), in a zone of its own if there is a third, with the same `site.env`, secrets and `web.env`, and without the backup timer.
2. Let it reach the database, and give it the ports of the table.
3. Add its `address:8080` to `GATES` in `/etc/caddy/site.env` on every server and reload Caddy. It gets requests as soon as its gate answers.
4. Add it to `SERVERS` for the next release, and to the figure collector.

Count the database connections again: each application server may open up to 40 through PgBouncer and about 16 directly.

## One server stops

The edges see within seconds that its gate does not answer and send everything to the others. Live connections break and come back by themselves. Jobs that it held go to another worker. If it was app1: turn on the backup timer on app2 and mount the backup folder there.

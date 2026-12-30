# Runbooks

One page for each alarm of [alerts.yml](../../deploy/alerts.yml). The clock sends most of them to `ALERT_CONTACT` by itself, once an hour at most, in one message.

## Before you start

On an application server, as root:

```sh
systemctl status 'marketplace-*' --no-pager
journalctl -u marketplace-worker -u marketplace-media -u 'marketplace-api@*' --since "1 hour ago" --no-pager | tail -n 200
sh -c '. /etc/marketplace/owner.env; psql "$OWNER_DATABASE_URL"'
```

The last line opens the database as its owner. Look first, change only what a page says. Do not copy names, numbers or message texts into chats or tickets. Request logs are in `/var/log/marketplace`.

Roles, to be given to people before launch: on-call engineer, database owner, senior reviewer, grievance officer, security contact, privacy contact, incident lead, each with a deputy.

If personal data may have been seen or taken by someone who should not have it, stop and go to [DataIncident](#dataincident).

## Closing the site for a while

Add `MAINTENANCE=on` to `/etc/marketplace/web.env` and restart `marketplace-web` on each server. Every page then answers 503 with "We are working on the site" and tells search engines to come back later. The API keeps running, so stop it too when the database must stand still. Take the line out and restart to open again.

## The outside watcher

`WATCHER_URL` in `/etc/marketplace/site.env` is asked once a minute by the clock. The watcher is a service outside our servers that calls the on-call engineer by a second way (a phone call, not our SMS or email) when the asking stops for 5 minutes. No supplier is chosen yet. Without the line nothing is asked, and a dead clock or a dead sender is told to nobody.

## SignOfLifeMissing

Told by the outside watcher. The clock does not run, the database is gone, both servers are gone, or our own alarm message cannot be sent.

1. Open the site. If it does not open, check the servers and the database with the host.
2. `journalctl -u marketplace-worker --since "15 min ago" --no-pager` on both servers. Look for "clock", "task on-call failed", "message not sent" and "sign of life".
3. `systemctl restart marketplace-worker`.
4. If the message cannot be sent, see [AlarmNotSent](#alarmnotsent).

Tell: incident lead if the site is down for more than 15 minutes.

## ProcessDown

The collector gets no figures from one API process.

1. `systemctl status 'marketplace-api@4320' 'marketplace-api@4321' --no-pager`, then `journalctl -u 'marketplace-api@4320' -n 100 --no-pager`.
2. `systemctl restart 'marketplace-api@4320'` (or 4321). One at a time.
3. `curl -s http://127.0.0.1:4320/health/ready` must answer `{"ok":true}`.
4. If the whole server is gone, the other one serves. See "One server stops" in [servers/README.md](../../deploy/servers/README.md).

Tell: incident lead if both servers are affected.

## ProcessSilent

An API, sending worker or media worker stopped without saying so and none took its place.

1. Find it: `select host, pid, supervise, heartbeat_on from pgboss.instance where stopped_on is null and heartbeat_on < now() - interval '2 minutes' order by heartbeat_on desc;`. `supervise` is false for an API process.
2. On that host: `systemctl status marketplace-worker marketplace-media 'marketplace-api@*' --no-pager` and restart the one that is not running.
3. A server that was removed on purpose: `delete from pgboss.instance where host = 'NAME';`.

Tell: nobody, unless it comes back.

## AlarmNotSent

The message to `ALERT_CONTACT` failed. The outside watcher gets no sign of life until a message goes through.

1. `journalctl -u marketplace-worker --since "1 hour ago" --no-pager | grep "message not sent"`.
2. Check the SMS or email supplier's status page, and `ALERT_CONTACT`, `SMS_` and `SMTP_URL` in `site.env`.
3. To reach you another way, set `ALERT_CONTACT` to an email address or a number on the other channel, then `systemctl restart marketplace-worker` on both servers.
4. Read what was meant to be said: `select details from system_run where name = 'alert';`.

Tell: the owner of each matter in that list.

## FailedRequests

More than 1 in 100 requests end in an error.

1. `journalctl -u 'marketplace-api@*' --since "15 min ago" --no-pager | grep "request failed" | tail -n 20`.
2. If it began with a release, run `deploy/roll-back.sh` from the release computer with `SERVERS` set.
3. If the errors are from the database, see [DatabaseConnections](#databaseconnections) and check that the primary is up.

Tell: incident lead if saving does not work.

## TooManyRefusals

Many requests are refused with "too many tries" (429). Someone is pressing the site, or a limit is too low for real use.

1. In `/var/log/marketplace`, find the addresses: `grep '"statusCode":429' api-$(date -u +%F).log | wc -l`, then match `reqId` with the request lines to see `ip` and `url`.
2. One address doing harm: close it at the edge or the host's firewall.
3. Real users behind one address: note it for the next change of `limits.ts`. Do not raise limits at night.

Tell: security contact if it looks like an attack.

## SlowSearch

1 search in 20 takes over half a second.

1. On the database: `select pid, now() - query_start as running, state, left(query, 80) from pg_stat_activity where datname = current_database() and state <> 'idle' order by 2 desc limit 10;`.
2. Check [SearchRowsLate](#searchrowslate) and the load of the database server.
3. Keep the text of the slowest query for the programmer. There is no second search to switch to.

Tell: database owner.

## SignInCodesFailing

Over 1 in 10 requests for a sign-in code fail.

1. `journalctl -u 'marketplace-api@*' --since "15 min ago" --no-pager | grep -E "code not sent|total of text messages"`.
2. Total used up: see [SmsStopped](#smsstopped). Otherwise check the supplier's status page.
3. Changing supplier is `SMS_URL`, `SMS_HEADERS`, `SMS_BODY` and `SMS_TEMPLATES`, then a restart of the API and worker.

Tell: incident lead if nobody can sign in.

## TooManyLiveConnections

One API process holds more than 20,000 live connections.

1. `ss -s` and `systemctl status 'marketplace-api@*' --no-pager` for memory.
2. Restart one process at a time. Browsers come back by themselves after a short random wait.
3. If it is real use, add a server ([servers/README.md](../../deploy/servers/README.md#adding-a-third-server)).

Tell: nobody at night.

## DiskFull

A disk of an application server has less than 15% free.

1. `df -h /var/lib/marketplace /var/log/marketplace /mnt/backup/marketplace`.
2. `journalctl --disk-usage`, then `journalctl --vacuum-size=1G`.
3. `ls -d /srv/releases/*` and remove releases older than the last two.
4. Do not delete request logs, stored files or backups by hand. Ask the host for a larger disk.
5. The database servers are not measured by this. Check their disks with the host.

Tell: database owner if the backup disk is the full one.

## DatabaseConnections

Over 80% of `max_connections` are in use.

1. `select usename, application_name, state, count(*) from pg_stat_activity group by 1, 2, 3 order by 4 desc;`.
2. Many "idle in transaction": `select pg_terminate_backend(pid) from pg_stat_activity where state = 'idle in transaction' and state_change < now() - interval '5 minutes';`.
3. If a new server was added, count again as in [servers/README.md](../../deploy/servers/README.md#adding-a-third-server).

Tell: database owner.

## DatabaseLogCopyLate

The copy of the database log to the second region is more than 10 minutes old. What was saved since then is lost with the region.

1. `select last_archived_wal, last_archived_time, last_failed_wal, last_failed_time, failed_count from pg_stat_archiver;` on the primary.
2. Read the database server's log for the failed copy command and follow `deploy/database-log-copy.md`.
3. Watch `df -h` there: the log piles up while it cannot be copied.

Tell: database owner at once.

## BackupMissing

No good backup for more than 26 hours.

1. On app1: `systemctl status marketplace-backup.timer marketplace-backup --no-pager` and `journalctl -u marketplace-backup -n 100 --no-pager`.
2. `mountpoint /mnt/backup/marketplace`. Mount it again if needed.
3. `systemctl start marketplace-backup` and wait for it to end.
4. If app1 is gone, turn the timer on on app2: `systemctl enable --now marketplace-backup.timer`.

Tell: database owner.

## BackupFaulty

The last backup failed, or the database names files that are not stored.

1. `select details, error from system_run where name = 'backup';`.
2. `journalctl -u marketplace-backup -n 100 --no-pager` and look for "Named in the database but not stored".
3. After the cause is fixed: `systemctl start marketplace-backup`.

Tell: database owner. Missing files of real users: incident lead.

## JobsFailed

Jobs gave up after all their tries, in the last hour.

1. `select created_on, data, output ->> 'message' from pgboss.job where name = 'failed' order by created_on desc limit 10;`.
2. `journalctl -u marketplace-worker -u marketplace-media --since "1 hour ago" --no-pager | grep -i fail`.
3. Fix the cause (scanner, file store, supplier). Uploads and checks are queued again by the clock.

Tell: nobody, unless users are affected.

## CleanupFailing

Removed files or kept pages could not be cleared: `edge.purge`, `files.settle` or `pages.refresh`. A removed picture may still be public.

1. `select name, state, retry_count, output ->> 'message' from pgboss.job where name in ('edge.purge', 'files.settle', 'pages.refresh') and state in ('retry', 'failed') order by created_on desc limit 10;`.
2. Check `EDGE_PURGE_URL`, the file store's status page and, for pages, `systemctl status marketplace-web --no-pager`.
3. After the fix the waiting jobs run by themselves. For a removal by legal order, clear the address at the edge by hand.

Tell: senior reviewer if the removal was ordered or urgent.

## JobsWaiting

The oldest job has waited over 10 minutes.

1. `select name, count(*), min(start_after) from pgboss.job where state in ('created', 'retry') and start_after <= now() group by 1;`.
2. Names ending in `.process`: `systemctl restart marketplace-media`. Others: `systemctl restart marketplace-worker`.
3. If it only grows after uploads, add a server with a media worker.

Tell: nobody at night unless messages are waiting.

## SmsNear

Seven tenths of the sign-in codes or of the other text messages of today are used. At the limit nobody new can sign in until midnight. Look at the SMS supplier's page for many messages to numbers that look made up, or from one place. If it is real use, raise the limit in the settings before it is reached.

Tell: incident lead if it looks like abuse.

## OffersOverdue

Offers were neither asked about nor paused a day after they should have been, so buyers may see properties that are gone. Look at the task `availability` in `system_run` and in the log of the worker, and restart `marketplace-worker`.

Tell: senior reviewer if it lasts into the next day.

## SavedSearchesLate

Saved searches have waited an hour longer than their period. Look at the task `alerts` in `system_run` and in the log of the worker. After a long stop it catches up by itself.

Tell: nobody unless it lasts a day.

## CleaningStuck

Three runs of the cleaning in a row ended at the same table: it has more old rows than one run can end, or a lock holds it. `select marker, details from system_run where name = 'retention';` names it. Look in the log of the worker for "not deleted". If it only is large, raise `retentionMinutes` in the settings for some days.

Tell: database owner.

## PageFaults

Browsers told of more than 20 faults in ten minutes. Open the site in the main flows, search, a property page and sign-in. `journalctl -u marketplace-web --since "1 hour ago" --no-pager | grep "page fault"` shows the page, the place in the code and the build of each. If it began with a release, roll back.

Tell: nobody unless a main flow is broken: then the incident lead.

## TasksLate

A task of the clock has not run well for three of its intervals.

1. `select name, ran_at, started_at, finished_at, error from system_run order by ran_at;`.
2. `journalctl -u marketplace-worker --since "1 hour ago" --no-pager | grep "task "`.
3. `systemctl restart marketplace-worker`. Tasks that are due run at once.

Tell: nobody, unless the task is `notices`, `complaints`, `duties` or `incidents`: then the senior reviewer.

## TasksFailing

A task has failed again and again.

1. `select name, ran_at, error from system_run where error is not null;`.
2. Look up the task in the journal as for [TasksLate](#taskslate).
3. A switch can stop `availability`, `alerts`, `prices`, `signals` and `trust-report`: for example `SWITCHES=jobPrices=off`, then restart the worker.

Tell: on-call engineer of the next day.

## NoticesFailed

Notices to people could not be sent in the last day.

1. `select channel, template, result, count(*) from notification where sent_at is null and (result in ('given_up', 'uncertain') or attempts >= 5) and created_at > now() - interval '1 day' group by 1, 2, 3;`.
2. Check the SMS or email supplier, and that each template in `SMS_TEMPLATES` is registered.

Tell: grievance officer if complaint or legal notices are among them.

## SmsStopped

A total of text messages for the day is used up. Codes and notices have one each: `sms:code` closes sign-in by mobile number until midnight, `sms:notice` keeps notices back until the morning.

1. `select bucket, hits from rate_limit where bucket like 'sms:%' order by right(bucket, 10) desc limit 4;`.
2. Check the request log for one address asking for many codes, and close it at the edge.
3. If the use is real and the owner agrees to pay, raise `SMS_CODES_PER_DAY` or `SMS_PER_DAY` in `site.env` and restart the API and worker.

Tell: owner of the company (money), security contact if it looks like abuse.

## MapsBudget

70% or more of the month's maps are used. At 100% pages show the list only.

1. `select bucket, hits from rate_limit where bucket like 'map:%' order by bucket desc limit 2;`.
2. Look for a robot in the request log.
3. Raising `MAPS_PER_MONTH` costs money: the owner decides.

Tell: owner of the company.

## SearchRowsLate

The search shows old answers.

1. `select count(*), min(changed_at) from search_change;`.
2. Check [TasksLate](#taskslate) for `search-rows`, then `systemctl restart marketplace-worker`.
3. If it stays, `journalctl -u marketplace-worker --since "15 min ago" --no-pager | grep "search-rows"` names the fault. Until it is gone, changed prices and new listings are missing from the search. Sold ones leave it at once.

Tell: nobody at night if the number falls.

## SearchRowsDifferent

The daily build of all search rows found rows that were wrong. It has put them right.

1. `select details from system_run where name = 'search-compare';` gives the count and the first ids.
2. Keep the ids for the programmer. If a removed offer is still shown, `manage migrate` builds every row again at once.

Tell: the programmer of the search, next working day.

## FilesWithoutRow

The daily sweep found stored files that no row names and did not remove them all. When there are very many it removes nothing: the database may be the wrong or an old one.

1. `select details from system_run where name = 'file-sweep';`.
2. Check that the API and worker use the right database, above all after a restore.
3. Do not delete files by hand.

Tell: database owner.

## FilesStuck

Uploads are not processed an hour after they arrived.

1. `systemctl status marketplace-media clamav-daemon --no-pager`.
2. `journalctl -u marketplace-media --since "1 hour ago" --no-pager | tail -n 50`.
3. Restart the one that is down. Waiting files are queued again by themselves. Nothing is let through unscanned.

Tell: senior reviewer if it lasts into the day.

## PicturesWaiting

Pictures have waited over a day for a person to look.

1. Open the staff pages and work through the picture queue.
2. If there are too many, ask for a second reviewer.

Tell: senior reviewer.

## CaseWaiting

The oldest case of a staff queue is more than a day old. The message and the label `queue` name it. Open the queue in the staff pages and take the oldest first. A visit or video call counts from its appointment.

Tell: senior reviewer.

## UrgentReportWaiting

An urgent report has no answer after an hour, and it has to be done within a few hours. Open the complaints queue and take it at once.

Tell: grievance officer at once.

## ComplaintsLate

A complaint is past the time the law gives.

1. Open the complaints queue in the staff pages and take the late ones first.
2. Answer or decide each and write the reason for the delay in the reply.

Tell: grievance officer at once.

## OrdersNear

An order of a court or authority is near or past its time.

1. Open Legal orders in the staff pages.
2. Remove, give the information or refuse, and write what was done. Ask the lawyer if the authority, the demand or the time is unclear.

Tell: senior reviewer and the lawyer at once.

## IncidentsNear

A report for a data incident is due.

1. Open the Incidents page as an administrator and read the times.
2. Follow [DataIncident](#dataincident).

Tell: incident lead and security contact at once.

## The standby database is gone

There is no alarm of its own: requests that save hang while reading works, because the main database waits for the standby before it says that data is saved (`synchronous_standby_names`). `select application_name, state, sync_state from pg_stat_replication;` shows no standby. Bring db2 back, or let the failover tool or the database owner take it out of `synchronous_standby_names` and reload, and put it back once it has caught up. While it is out, a loss of db1 loses data.

Tell: database owner at once.

## DataIncident

Someone may have seen, changed or taken data they should not have. Times count from the moment it was noticed. Source: the incident plan in [privacy and security](privacy-security.md#incident-plan).

| Time | Do | Who |
| --- | --- | --- |
| At once | Write down the time noticed. Contain it without destroying evidence: do not wipe disks, delete logs or rebuild the server | On-call engineer |
| Within 1 hour | Name an incident lead, judge how serious it is, start the log | Incident lead |
| Within 6 hours | Report to CERT-In if the incident type is listed | Security contact |
| Without delay | If personal data is affected, tell the people concerned and the Data Protection Board | Privacy contact and lawyer |
| Within 72 hours | Detailed report to the Board | Privacy contact |
| After recovery | Fix the cause, review within 5 working days, follow the actions | Incident lead |

The Incidents page keeps the times, warns before each report is due and tells the affected people. Reports to CERT-In and the Board are sent by hand. The duties of the data protection law start on 13 May 2027; we plan to follow them from launch.

### Report to CERT-In, within 6 hours

1. An administrator opens the incident on the Incidents page.
2. Send what is known now. Details can follow.
3. Say: when it was noticed, what happened, which systems, what has been done, whom to contact.
4. Keep a copy and the time of sending in the incident log.

The lawyer must give: the list of incident types that have to be reported, where and in which form the report is sent, and who may sign it.

### Report to the Data Protection Board, within 72 hours

1. First message without delay, then the detailed report within 72 hours.
2. The people affected get a message in Hindi and English: what happened, when, what data, likely effects, what we did, what they can do and whom to contact. The Incidents page sends it.

The lawyer must give: where and in which form the Board is told, what the detailed report must contain, and whether a given case affects personal data.

# Launch readiness plan

Kept as a record of an earlier step. [master-plan.md](../master-plan.md) has the present order of work, and documents 04, 06, 07, 10 and 17 describe the product as it is.

The product works on a developer's machine. This plan covers what the code still needs before strangers can trust it with their papers: recovery, evidence, legal duties and less dependence on other companies. It follows a reading of the code on 24 December 2026, after the [real estate plan](12-real-estate-plan.md).

Nothing here costs money or needs hosting. Where a paid supplier or a lawyer is needed, the code is made ready and the item is listed in section 6.

## 1. Order of work

| No. | Part | Why it matters | State |
| --- | --- | --- | --- |
| L1 | Key rotation | One fixed key opens every paper and phone number. If it leaks there is no way out | Built |
| L2 | Backup and restore | A broken disk loses everything today | Built |
| L3 | Malware scan | Papers are opened by reviewers and buyers | Built |
| L4 | Security log | An attack or an order needs a year of evidence. Today the log only goes to the screen | Built |
| L5 | Orders and legal holds | Our policy promises action within 3 hours of an order, but staff have no place to record one | Built |
| L6 | Incident register | CERT-In, the Data Protection Board and affected people must be told in time | Built |
| L7 | SMS and email senders | Production refuses to start without a real sender | Built |
| L8 | Data rights | The download misses records, and a nominee cannot be recorded | Built |
| L9 | Contact details closed to the API | One faulty query could list every encrypted number | Built |
| L10 | Monitoring | Nobody would notice a failed job, a full queue or a missed backup | Built |
| L11 | Website header, checks and server files | HTTPS only, the same checks on any machine, a repeatable installation | Built |
| L12 | Own call relay and own map | Visitors' addresses reach other companies | Built |

"Built" means the code and its tests are in the repository and the full set of checks has passed.

The scanner, SMS and email senders were tried against stand-ins. The files in `deploy/`, the workflow, the call relay and our own map server have not been run.

## 2. Design

### L1 Key rotation

- Every encrypted value starts with a short mark and the number of the key that made it. Values made before this change have no mark and still open.
- `DATA_KEY` encrypts. `DATA_KEYS_OLD` lists keys that may only open. `HASH_KEY` and `HASH_KEYS_OLD` work the same way for finding a phone or email.
- `pnpm --filter server manage rotate` writes contacts and papers again with the current key. It can stop and continue, and it ends by saying how many values still need an old key. An old key is removed only at zero.
- The hash of an owner's contact given by a broker cannot be made again without that contact. It keeps working while the old hash key is listed.

### L2 Backup and restore

- `manage backup` reads every table in one read-only snapshot, and stores each table and each file encrypted with `BACKUP_PUBLIC_KEY`. The server can lock a backup but not open it. The private key is kept offline by two people.
- `BACKUP_DIR` must be another disk or a mounted remote folder. A file already there is not copied again. This is also the second copy of photos and papers.
- A list with the size, row count and hash of everything is written last, so an unfinished backup is never used.
- `manage restore` works only on an empty database. It creates the tables from the migrations, loads the rows, checks every count and hash, and queues unfinished file checks again.
- Backups older than `BACKUP_DAYS` (35) are deleted together with files no other backup needs, so erased personal data does not live on.
- The server's timer runs it each night. Continuous copying of database changes, which reduces loss from a day to minutes, belongs to hosting.

### L3 Malware scan

- The worker sends each upload to ClamAV on our own server before anything else reads it. A bad file is refused with a reason.
- If the scanner does not answer, the file waits and is tried again. It is never let through.
- Production refuses to start without a scanner.

### L4 Security log

- Requests are written to one file a day in `LOG_DIR` as well as the screen, without codes, search words or tokens, and deleted after `LOG_DAYS`. The smallest value allowed is 365.
- Sign-ins, wrong codes, blocked staff access, opened papers, downloaded data and changed passkeys are also stored as security events with the address and device. They cannot be edited, and are deleted after a year.
- One year covers both the [one year in the data protection rules](https://dpdpactindia.in/blog/dpdp-time-limits/) and the [180 days asked by CERT-In](https://grc.radiatus.com/frameworks/cert-in-directions). Both sources are second-hand and a lawyer must confirm the periods.

### L5 Orders and legal holds

- Staff record who sent an order, its reference, when it arrived, what it covers and the time allowed, which is 3 hours unless the order says otherwise.
- A hold stops automatic deletion of an account's papers, chats and contact details until it is released.
- Carrying out an order removes the offer or photo it names, or records what was given or why it was refused. An account is suspended only through the existing two-person step.
- The affected person is told, unless the order forbids it.
- Administrators are warned when three quarters of the time has passed.

### L6 Incident register

- An administrator opens an incident with the time it was noticed. The register works out when CERT-In (6 hours) and the Board (72 hours for the full report) must hear, and warns before each.
- It lists the affected accounts, chosen one by one or by everyone who signed in during a period.
- The message to people is written in both languages, sent once to each person, and stays readable in their account.
- We report to CERT-In and the Board by hand. The register keeps the times and references.

### L7 SMS and email senders

- Email goes through any SMTP server, so a self-hosted one also works.
- SMS goes through a provider's web address with our registered template numbers. The request's shape is a setting, so no provider is built in.
- With `SMS_PROVIDER=off` the site opens with email sign-in only, and says so when a mobile number is typed.
- A notice that fails is tried again up to five times with growing pauses.

### L8 Data rights

- The copy holds everything about the person, table by table, and names what it leaves out and why (`data-copy.ts`).
- A person can name, change and remove a nominee. The contact is encrypted, and only support can read it for a request.

### L9 Contact details closed to the API

- The API's database role loses the right to read encrypted contacts and their hashes. Two database functions give back only a match for a known hash, or the signed-in person's own contact.
- Rules for each row were added to the new tables here, and to all others by migration 020.

### L10 Monitoring

- `/metrics` gives request counts, times and errors, waiting and failed jobs, late complaints, and the age of the last backup. It needs a secret and answers nothing without one.
- The worker sends one message an hour at most to `ALERT_CONTACT` when a job fails, the queue is stuck, a backup is late or a legal deadline is near.

### L11 Website header, checks and server files

- The website tells browsers to use HTTPS only.
- A workflow file runs lint, types, tests, build and the package check. It starts only by hand, because automatic runs use up the account's free minutes.
- The `deploy` folder holds service files, a web server file with HTTPS, and settings for ClamAV and the call relay. They cannot be tried on this computer and say so.

### L12 Own call relay and own map

- The server hands out relay names and passwords that last a few hours, so nobody can take a permanent one from the page.
- The map comes from one supplier behind one file (`apps/web/lib/map-supplier.ts`). OpenFreeMap is no longer used.

## 3. New data

| Table | Holds | Kept |
| --- | --- | --- |
| `security_event` | What happened, account, address, device | One year |
| `legal_order` | Order, times, action taken | As the lawyer decides |
| `legal_hold` | What must not be deleted, and for which order | Until released, then with the order |
| `data_incident`, `data_incident_person` | Incident, report times, who was told and when | As the lawyer decides |
| `nominee` | Name, relation, encrypted contact | With the account |
| `system_run` | Last backup and last alert | Replaced each time |

They arrive in migration `008_launch_readiness.sql`. Earlier migrations are not changed.

## 4. How each part is tested

- L1: values made with an old key, without a mark and with an unknown key. A stopped rotation continues.
- L2: a full database with files is backed up, restored into an empty one and compared. A changed byte, a missing file and a wrong key are refused.
- L3: a stand-in scanner answers clean, infected, too large and not at all.
- L4: a wrong code and a denied staff request leave an event, and a code never appears in a log file.
- L5, L6: due times, one notice for each person, holds that stop deletion, and people without the role are refused.
- L7: a stand-in SMTP server and web address, with failures and repeats.
- L8, L9: the download is complete, and the API's database role is refused when it asks for contacts directly.
- L10: the secret is needed, and one fault sends one message.

## 5. Rules while building

1. A missing security setting stops production from starting. It is never only a warning.
2. When a safety check cannot run, the answer is no.
3. Staff actions here need a reason and are in the audit record.
4. Documents, tests and code change together.

## 6. What code cannot finish

| Needed | From whom |
| --- | --- |
| Final terms, privacy notice, Hindi legal text and Chhattisgarh rules | Lawyer |
| Whether the site must register with RERA as an agent. [Punjab asked portals to register](https://constrofacilitator.com/punjab-rera-asks-property-platforms-to-register-as-agents/) in 2022 and we did not find how it ended | Lawyer and the state regulators |
| Dates and duties under the data protection rules, which most guides place at [13 May 2027](https://theintect.com/resources/dpdp-rules-2025-compliance-clock/) | Lawyer |
| Registered company, tax advice, named grievance, privacy and security contacts | Owners |
| Registered SMS sender and message templates | SMS company, paid |
| Independent security test | Tester, paid |
| Server, second disk or remote folder, domain | Hosting, paid |
| Map key of an Indian supplier, with the official border | Map supplier |

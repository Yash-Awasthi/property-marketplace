# Master plan: property marketplace

Date: 25 December 2026. Written for commit `6f4d437` of `property-marketplace`. This plan merges every review in the folder `property-reports`. Nothing in the project was changed for it.

| | |
| --- | --- |
| Findings after merging | 208: 10 Critical, 68 High, 79 Medium, 51 Low |
| Tasks | 119 in 8 stages, with 7 gates |
| Longest chain to the public opening | 20 tasks (section 5.3) |
| Checked by a script | No circle in the graph, no file shared by two tasks that may run at the same time, every report finding placed, every file reference exists |

**Contents**

0. How to use this plan
1. Verdict and proposal
2. Sources, and what was corrected
3. Target design
4. Rules for working side by side
5. Stages and graph
6. Task cards
7. Register of findings
8. The 54 features
9. Work that depends on others
10. Rivals and roadmap
11. Data changes, release and way back
12. Tests, gates and opening list
13. Risks
14. Decisions for the owner
15. Where each report finding went
16. Files with more than one task

## 0. How to use this plan

1. The eight decisions that block stage 1 were taken on 25 December 2026 (section 14.1). Take the open ones in section 14.2 before the stage they name.
2. Start the outside work in section 9 on the same day. The SMS sender, the lawyer, the hosting and the map contract take longest and do not depend on code.
3. Take a task from section 5 whose waiting list is finished. Read its card in section 6 and the findings it names in section 7.
4. Change only the files on the card. If another file is needed, follow rule 4.3.
5. Merge in the order of the graph. Stop at each gate until its conditions in section 12.2 are true.

Sizes are S, M and L. They compare tasks with each other and are not a promise of days. For the longest chain they count as 1, 2 and 4.

Severity was set again for this plan. Where reports differed, the level follows what the code allows today, not the loudest report.

- **Critical**: blocks opening, or exposes private data or breaks the law as soon as real people use it.
- **High**: many people meet it, or it breaks a main promise.
- **Medium**: wrong in some cases, with a way around.
- **Low**: small, rare or only untidy.

## 1. Verdict and proposal

### 1.1 Verdict

The base is good: one page for each property, rules in the database, encrypted contacts and papers, careful texts in two languages. It is not ready to open. These block it:

- **ADM-01** The first administrator cannot appoint anyone. Repair in S2-01, S5-02.
- **ADM-04** Any reviewer can open any private chat. Repair in S2-03.
- **PRV-01** Aadhaar cards can be uploaded and kept, though the policy says the number is never stored. Repair in S2-30, S2-31, S3-01.
- **PRV-02** Deleting an account leaves the property page, the exact pin and all photos public. Repair in S2-18, S2-21, S2-22.
- **LST-01** Land needs a live video check that the product cannot hold. Repair in S2-09, S2-27, S3-01.
- **NOT-01** SMS without a registered template is dropped and marked as sent. Repair in S2-13, S2-15, S5-02.
- **OPS-01** The example settings stop every program. Repair in S0-05.
- **OPS-11** There is no place to run it. Repair in S4-07, S5-01.
- **LAW-01** Draft legal pages with empty brackets are served and accepted at sign-in. Repair in S3-15, S5-06.
- **LAW-02** No listing can go live before the state rules are reviewed. Repair in S5-06.

Four of these need other people as well as code: hosting, legal texts, the reviewed state rules and the registered SMS templates.

### 1.2 Proposal

**Be the checked property record for one city first, with land as the strong point.** The large portals win on number of listings and on advertising. They cannot easily show all sellers of one property on one page, dated proof with its limits, and free contact without showing a phone number. That is already designed here. The plan finishes it, proves it in Raipur, and only then grows.

Seven recommendations:

1. **Keep one code base and one PostgreSQL.** Do not move to many small services. Split the work into processes that can grow on their own: site, API, live connections, sending, media. The team stays small and the data stays in one place.
2. **Repair trust before adding features.** Stages 0 to 3 add almost no new feature. They make the promises true that the site already makes.
3. **Split large files first, without changing behaviour.** About a dozen files hold most of the conflicts. After stage 1, many people can work at once.
4. **Let shared lists have one owner.** Error codes, settings, notice texts, answer types and migrations change only in five tasks. This removes the main cause of merge conflicts.
5. **Open in three steps:** staging, a closed pilot with 100 checked listings, then Raipur.
6. **Grow by offices.** Brokers and builders bring most listings. Teams, import and leads come before payments.
7. **Take money last.** Fees stay off until the lawyer, the payment company and the refund road are ready.

### 1.3 What makes it an enterprise product

| Ability | Today | After this plan | Tasks |
| --- | --- | --- | --- |
| Teams of brokers and builders | One person, one account | Offices with roles, handover and shared chats | S6-05 |
| Many listings at once | By hand | Import with a test run and the same checks | S6-06 |
| Leads | A list of chats | States, reminders, time to answer, export | S6-07 |
| Interface for partners | None | Keys, limits, signed events, sign-in through the office's own system | S7-11 |
| Access by staff | Any reviewer can open any chat | Only with a case, claimed, logged, two people for strong actions | S2-01, S2-03, S2-06 |
| Data rights | Partly | Download, correction, consent and deletion that end in a result | S2-18, S2-21 |
| Release | Not built | Without a stop, back with one command | S4-07 |
| Recovery | One nightly copy | At most 5 minutes of loss, under 4 hours to come back, practised | S4-09, S5-03 |
| Watching | Figures exist, nobody reads them | Alarms with an owner and a page of steps | S4-13 |
| Proof of security | Own tests | Outside test, access review every three months | S5-04 |
| Money | A model without payment | Tax invoices, refunds, daily comparison | S7-02 |
| New states | Needs a code release | Import, two approvals, a written procedure | S2-08, S7-09 |
| Numbers for the owner | None | Separate copy without personal data | S7-12 |

## 2. Sources, and what was corrected

### 2.1 What was merged

| Code | File | State | Findings used |
| --- | --- | --- | --- |
| RC | `report_claude.md` | Complete | 65 |
| R01 | `report-01.md` | Complete | 49 |
| R02 | `report-02.md` | Complete | 27 |
| R03 | `report-03.md` | Complete | 29 |
| R04 | `report-04-msg_transcript.md` | Notes only. The connection ended before the report was written | 38 numbered and 10 from the notes |
| R05 | `report-05.md` | Complete | 27 and 1 from the text |
| R06 | `report-06-msg_transcript.md` | Notes only, same reason | 42 |
| R07 | `report-07.md` | Complete | 30 |
| R08 | `report-08.md` | Complete | 38 |
| R09 | `report-09.md` | Complete | 39 |
| R10 | `report-10.md` | Complete | 38 |
| none | `report-11.md` | Empty frame without findings | 0 |
| PF | `parts\part-flint-server-marketplace-oc-orchestrator.md` | Complete | 25 |
| PI | `parts\part-iceman-web-public-oc-orchestrator.md` | Complete | 22 |
| PP | `parts\part-pickle-tests-ci-oc-orchestrator.md` | Complete | 15 |
| PV | `parts\part-vl-docs-legal-competitors-oc-orchestrator.md` | Complete | 29 |
| none | `parts\part-hy4-server-tx-jobs-oc-orchestrator.md` | A checklist without findings | 0 |
| none | `parts\part-nemotron-data-ops-oc-orchestrator.md` | Only counts (4 Critical, 7 High, 11 Medium, 7 Low), no text | 0 |

The findings behind the counts in the last file cannot be recovered from it. Its area (data and running) is also covered by the complete reports.

### 2.2 Claims that were checked and not carried over

Where reports disagreed, or a claim looked doubtful, the code was read again. These are not in the register:

| From | Claim | Result |
| --- | --- | --- |
| PF 2 | Any signed-in person can open any private paper by its id | Wrong. The database row rule `own_document` (database/003_access.sql:173-175) returns the row only to its owner or to a reviewer with an open access record. The route comment at media.ts:316 says the same. |
| PF 4 | Certified land records are shown as uncertified | No code can store a certified record, so false is always right. The unused column is left for the supplier in S7-04. |
| PF 1 (part) | Pages repeat and skip properties in Best order | The inner list is the same for every page and the outer order ends with the id, so pages do not repeat. Only the cut at 1,000 is real (SRC-04). |
| PI 19 | The seller page crashes without offers | The API answers 404 when there are no offers (conversations.ts:760), so the page never gets an empty list. |
| R10 H7 (part) | The map has no border filter at all | There is one at map.tsx:30-38. It is weak, which MAP-01 covers. |
| R08 H6 (part) | Zoom to level 4 to 6 to see the borders | The map stops at level 8 (map.tsx:92). |
| R04 L-4 | Retries come after 4, 16, 64 and 256 minutes | The update uses the old number of attempts, so 1, 4, 16 and 64 minutes is right (clock.ts:274). |
| R04 (note) | Pins more than 1 km from the centre of a place go to a reviewer | The distance counts from the edge of the locality, not from its centre (matching.ts:243-248). |
| R04 L-16, L-17, L-19, L-20 | Left in the notes without a fault | The author of the notes marked them as fine or not worth reporting. |
| R04 L-9 | The hash of each original file is public | It is read for sorting and removed before the answer (properties.ts:137). |
| PV H10 (part) | There is no deletion job | deleteOldData exists and runs hourly. It is incomplete, which PRV-03 covers. |
| PV C6 (part) | The legal texts are not live | The page serves them (LAW-01). |
| PV feature table | The farmland notice and fraud detection are missing | Both exist: property/[id]/page.tsx:286-291 and clock.ts:499-541. |
| PF 17 (part) | A draft answers 404 on the public page | Correct behaviour. A preview for the seller is added in LST-29. |
| PF 12 | An unknown place answers 400 instead of 404 | It is a wrong field in a form, so 400 with the field name is right. |
| PF 21 | Changes without an origin and without a cookie are let through | Such a request has no person and is refused at sign-in. |
| PF 14, PF 19, PF 25, PI 16, PI 17 | Cosmetic notes or design choices | No change needed. The unused constant at properties.ts:293 goes with task S2-22. |
| R10 H5 (part) | The figures cannot be reached through the web server | That is on purpose (Caddyfile:8). The missing instruction is in SCA-09. |
| R03 F (part) | There is no workflow file | It exists at .github/workflows/check.yml. OPS-04 covers what it lacks. |

### 2.3 Points where reports disagreed

| Question | Reports | Result |
| --- | --- | --- |
| Is sign-in by phone built? | Some say working, one says missing | Built, but off in the example settings and without a sender (ACC-01) |
| Is the order of results wrong on every page? | One says pages repeat | They do not repeat. Listings beyond 1,000 are never ranked (SRC-04) |
| Are payments a fault? | Some High, some "waiting" | A fault only when switched on. It must not be switched on before S7-02 |
| Do missing SMS templates matter? | Up to Critical in the reports | Critical for opening, because security, legal and visit messages vanish and are marked as sent (NOT-01) |
| Is the public exact pin a fault? | High, Medium or not named | Decided by the owner (D-02): the exact pin stays public. The seller is told and agrees before sending |
| How strict is the check of identity for buyers? | Praised and criticised | A decision (D-03), measured in the pilot |

## 3. Target design

### 3.1 How it runs

```mermaid
flowchart TB
  P["Phone or computer"] --> E["Edge: limits, kept pages, public files"]
  E --> W1["Site, two or more"]
  E --> A1["API, two or more"]
  E --> L1["Live connections, two or more"]
  W1 --> A1
  A1 --> B["PgBouncer"]
  L1 --> B
  B --> D[("PostgreSQL main")]
  D --> D2[("Standby in the second zone")]
  D --> D3[("Log copy in the second region")]
  A1 --> O[("File storage: public and private")]
  E --> O
  B --> S1["Worker: jobs and sending"]
  B --> M1["Worker: files, without internet"]
  M1 --> O
  O --> O2[("File copy in the second region")]
  S1 --> X["SMS, email, browser notices"]
  P -.-> R["Relay for calls"]
  S1 --> Z["Outside watcher"]
```

- **Site**: keeps public pages for a time and learns by name what changed.
- **API**: decides everything. Each process can stop at any time.
- **Live**: the same program with only the live connections, so a release of the API does not cut calls.
- **Sending** and **media**: two kinds of worker. Media has no way to the internet.
- **PostgreSQL**: the only place of truth, also for the queue and for search. A search engine of its own comes only if S7-10 shows the need.

### 3.2 Layout of the code after stage 1

| Old file | Lines | New parts | Task |
| --- | --- | --- | --- |
| `modules/staff.ts` | 1,201 | 20 files in `modules/staff/` | S1-01 |
| `modules/conversations.ts` | 791 | 8 files in `modules/conversations/` | S1-02 |
| `modules/offers.ts` | 694 | 7 files in `modules/offers/` | S1-03 |
| `modules/identity.ts` | 605 | 11 files in `modules/identity/` | S1-04 |
| `modules/commerce.ts` and `modules/trust.ts` | 570 and 381 | 8 files and 3 files | S1-05 |
| `modules/search.ts` | 437 | 7 files in `modules/search/` | S1-06 |
| `clock.ts` | about 640 | 17 files in `clock/` | S1-07 |
| `sections/offer.tsx`, `settings.tsx`, `chat.tsx` | 637, 550 and 504 | 7, 8 and 4 files | S1-08 |
| `staff/console.tsx` | 786 | 11 queue files and the workspace | S1-09 |
| `property/[id]/page.tsx` | 532 | 4 files | S1-10 |

The old file stays as a thin main file. It registers the parts and passes on the exports that others use today:

| Export | Used by | Must stay in |
| --- | --- | --- |
| `markRead`, `messageInput`, `saveMessage` | live socket | `conversations.ts` |
| `ownOffer` | media, trust | `offers.ts` |
| `accountOf`, `contact`, `ownContact`, `startSession` | offers, staff, passkeys, server command | `identity.ts` |
| `pickAdvert` | search | `commerce.ts` |
| `tick` and the functions used by the tests | worker, tests | `clock.ts` |

### 3.3 Rules between modules

1. A module uses another one only through its thin main file. The check is in S0-03.
2. Whether something is public is decided only in `visibility.ts`. Whether an offer may be live is decided only in `publishing.ts`. What an account may do is decided only in `restriction.ts`. Which file disappears is decided only in `take-down.ts`. How long data stays is decided only in `retention.ts`.
3. Calls to suppliers happen outside of a database transaction, always.
4. Each supplier sits behind one small file, so it can be exchanged: SMS, email, map, identity, payment, calls, storage, land records.

### 3.4 Migration 009: everything stage 2 needs

Only additions. The old program must run on it.

| Table | Change | Used by |
| --- | --- | --- |
| `offer_check` | `evidence` (fingerprint), `decided_at`, `expires_at`, and the new kind `site_visit` | S2-09, S2-04 |
| `verification`, `authority`, `offer_paper` | `reviewed_document_id`, `revoked_at`, `revoked_by`, `revoke_reason` | S2-04 |
| `staff_access` | subject case: `verification_id`, `authority_id`, `offer_paper_id`, `legal_order_id`; a rule that one case is named and that a complaint belongs to that chat | S2-03 |
| `account` | `notice_language`, `delete_after`, `restricted_reason`, `restricted_until` | S2-02, S2-20, S2-21 |
| `contact_change` (new) | account, kind, new hash and encrypted value, code, waiting until, stopped at | S2-20 |
| `session` | `fresh_until`, `scope` with `full` or `appeal` | S1-13, S2-19 |
| `property` | `project_name`, `public_until` | S2-12, S2-22 |
| `property_submission` (new) | the facts as each seller sent them, with who and when | S2-12 |
| `authority` | `asked_at`, `ends_at` for a request to an owner | S2-13 |
| `visit` | `seller_said`, `buyer_said`, `said_at`, state `disputed` | S2-25 |
| `call_record` | `conversation_id` may be empty if `live_video_check_id` is set, exactly one of them; `last_sign_at`; results `cancelled` and `ended` | S2-24, S2-27 |
| `live_video_check` | `proposed_times`, `accepted_at`, `cancelled_at`, `expires_at`, `position` | S2-27 |
| `site_visit` | `proposed_times`, `accepted_at`, `cancelled_at`, `result`, `accuracy_m`, `expires_at` | S2-07, S2-27 |
| `review` | `hidden_at`, `hidden_by`, `reply_hidden_at` | S2-05, S2-25 |
| `complaint` | subject `review`, `group_id`, `urgent_lowered_by`; new table `complaint_file` | S2-28 |
| `queue_claim` (new) | queue, case, person, ends at | S2-06 |
| `media` | `screening`, `screened_at`, `altered_found`, `hidden_until`, `hidden_reason` | S2-30, S2-31, S2-32 |
| `account_storage` (new) | bytes stored and bytes today for each account | S2-31 |
| `notification` | `result` with sent, no address, not set up, given up; `handed_over_at` | S2-15, S2-16 |
| `system_run` | `started_at`, `finished_at`, `marker`, `error` | S2-16 to S2-18 |
| `offer_view` (new) | offer, day, secret visitor mark. Deleted after two days | S2-22 |
| `saved_search` | `seen_until`, `consent_at` | S2-17 |
| `professional`, `referral` | encrypted contact, languages, `licence_ends_at`; `sent_at`, `answered_at` | S2-29 |
| `place_import` (new), `locality` | number of the import, the person who approved; `parent_id`, `kind` for state, district, city and locality | S2-08 |
| `state_rule_set` | `approved_by`; a rule that opening needs a second person | S2-08 |
| `property_change` | the trigger also stores PIN code and boundary | PRV-21 |
| functions | take away from `PUBLIC`, give by role | PRV-19 |

Later migrations: 010 prepared search row (S4-01), 011 row rules (S4-05), 012 growth (S6-01), 013 money and reach (S7-01), 014 split tables (S7-10). If a correction is needed in between, it takes the next free number and the later ones move up.

### 3.5 Shared lists for stages 2 and 3 (task S1-12)

**Error codes**

| Code | Answer | When |
| --- | --- | --- |
| `RESTRICTED` | 403 | The account may not do this at the moment |
| `APPEAL_ONLY` | 403 | This session opens only the appeal |
| `FRESH_CHECK` | 403 | Confirm with a code or passkey first |
| `CASE_NEEDED` | 403 | No open case names this chat or paper |
| `LAST_ADMIN` | 409 | Two administrators must remain |
| `CLAIMED` | 409 | A colleague works on this case |
| `PAPER_CHANGED` | 409 | The paper was replaced while it was open |
| `OFFER_EXISTS` | 409 | Another offer of this person is already there |
| `VISIT_STARTED` | 409 | The visit has begun |
| `CONTACT_USED` | 409 | The contact belongs to another account |
| `VERSION_NEEDED` | 428 | The edit does not say which version it changes |
| `PRICE_NEEDED` | 422 | A compulsory price or term is missing |
| `PAPER_KIND` | 422 | This paper does not fit the role |
| `IDENTITY_NUMBER` | 422 | The file shows a full Aadhaar number. A masked copy is accepted |
| `ACCOUNT_FULL` | 422 | No space left for this account |
| `PLACES_NEEDED` | 422 | The state has no places yet |
| `REASON_NEEDED` | 422 | A reason code is missing |
| `SMALL_TASK` | 429 | The browser must solve a small task first |
| `TRY_LATER` | 503 | Storage or a supplier does not answer |

**Notices**, each in Hindi and English, each with a registered SMS template if it may go by SMS: `enquiry_first`, `availability_ask`, `check_ends_soon`, `check_ended`, `check_revoked`, `account_restricted`, `appeal_open`, `complaint_received`, `visit_say`, `visit_disputed`, `sale_say`, `owner_request_ended`, `state_opened`, `contact_changing`, `contact_changed`, `deletion_started`, `deletion_cancelled`, `download_ready`, `video_times`, `video_soon`, `photo_hidden`, `review_hidden`, `referral_sent`, `referral_no_answer`, `sms_budget` (staff), `disk_low` (staff), `job_late` (staff).

**Settings with a first value**, to tune in the pilot:

| Setting | First value |
| --- | --- |
| Fresh check | 5 minutes |
| Staff access to a private thing | 30 minutes |
| Claim of a case | 20 minutes |
| Codes for one number by one requester | 5 an hour |
| Codes for one address | 300 an hour, 20 an hour for numbers never seen before |
| SMS for the whole site | A daily total set by the owner |
| Identity check, business check, live video check, staff visit for land | 2 years, 1 year, 12 months, 12 months |
| Reminder before the end of a check | 30 days |
| Pause after a question about availability | 48 hours at the earliest |
| Request to an owner | 3 a day for each number, ends after 30 days |
| Time to object to a visit | 72 hours |
| Time to cancel a deletion | 7 days |
| Storage for an account | 3 GB, 1 GB a day, 10 GB after a passed identity check |
| Largest video | 300 MB |
| Free disk that stops uploads | 15% |
| Smallest number of records for a price | 30 |
| Distance of a staff visit | 50 m for buildings, 200 m for land |

**State rules** get four more fields: which live checks land needs (video call, staff visit, either or both; the first value is both), for which land a boundary is compulsory, the format of registration numbers, and official links for land and RERA records.

### 3.6 Who may do what

**State of an account**

| Action | Active | Restricted | Suspended | Leaving (7 days) |
| --- | --- | --- | --- | --- |
| Read public pages | yes | yes | yes, without account | yes |
| New listing, upload, new chat, call, visit | yes | no | no | no |
| Answer in a chat that exists | yes | yes | no | no |
| Live offers | shown | paused | removed | hidden |
| Report and appeal | yes | yes | appeal only | yes |
| Download, correct, delete | yes | yes | through the appeal session | download and cancel |
| Security notices | yes | yes | yes | yes |

**Staff**

| Action | Support | Reviewer | Administrator | Second person |
| --- | --- | --- | --- | --- |
| Answer complaints, data requests | yes | yes | yes | no |
| Find a person by exact contact | yes, with reason | yes, with reason | yes, with reason | no |
| Decide papers, photos, matches | no | yes | no, unless also reviewer | for risky cases |
| Open a private chat or paper | no | with a case | no | no |
| Remove an offer, hide a file or review | no | yes | no | no |
| Restrict an account | no | yes, looked at within 48 hours | yes | no |
| Ban, or lift a ban | no | propose | approve | yes |
| Give or take a role, reset a passkey | no | no | yes | yes |
| Open or close a state, import places | no | no | yes | yes |
| Orders, incidents | no | orders | both | to end a hold |

Nobody decides about themselves, about their own report or in their own appeal.

**Papers by role of the seller**

| Role | Compulsory proof |
| --- | --- |
| Owner | Identity, and a title or tax paper with the owner's name |
| Representative | Identity, power of attorney, and the owner's title |
| Broker | Identity, valid RERA registration, and the owner's yes. The owner's title must have passed |
| Builder | Business check, and a valid project registration for each project |

### 3.7 How long data stays

Starting periods. They follow `docs/04-architecture.md` and `docs/09-privacy-security.md`. Where a table has no period today, the last column says "new". The lawyer confirms each one (X-04). DPDP Rule 8(3) may ask for one year as a minimum from 13 May 2027, also for data that is hidden at once.

| Data | Leaves the public | Erased | |
| --- | --- | --- | --- |
| Account, contacts, nominee | At once | One year after deletion | as today |
| Identity papers | never public | Result kept while active and one year. The card itself 30 days after the decision, if the lawyer agrees | new |
| Ownership papers | never public | One year after the check or the end of the offer | as today |
| Photos, videos, descriptions of an ended offer | At once, the page without pin stays 90 days | One year after the end | new |
| Files never attached or never finished | never public | 7 days | new |
| Chat and its files | never public | One year after the last message | as today |
| Calls, visits, shared visit links | never public | One year | new |
| Reviews | With the account of the author: name removed | One year after hiding | new |
| Notices | | 90 days after reading, one year at most | new |
| Saved items and searches | | With the account, or after two years without use | new |
| Requests to owners that ended | | Contact hash after 30 days, row after one year | new |
| Corrections, matches, signals | | One year after the decision | new |
| Complaints and appeals | | Three years after the end | new, lawyer |
| Payments and invoices | | As tax law requires | as today |
| Security events, logs, staff access | | One year | as today |
| Marks for counting views | | 2 days | new |
| Backups | | 35 days | as today |

A complaint, a dispute or an order holds the rows it names, until it ends. Two people end a hold.

### 3.8 Targets

From `docs/04-architecture.md`, with the size to prove them at:

| Measure | Target |
| --- | --- |
| Search, property pages, chat | 99.9% in a month |
| Loss of confirmed data if one server or zone fails | None |
| Coming back after a zone failure | Under 2 minutes, by itself |
| Loss if the region fails | At most 5 minutes |
| Coming back in a second region | Under 4 hours, started by a person |
| Main content on a phone, 75th percentile | Under 2.5 seconds |
| Answer to a tap, 75th percentile | Under 200 ms |
| Server, 95th percentile | 300 ms, search 500 ms |
| Size for the proof | 1 million properties, 3 million offers, 5 million messages, 20,000 live connections |
| New photo ready for the public, 95th percentile | 2 minutes, without waiting for a person |
| SMS or email handed over, 95th percentile | 30 seconds |
| A removed page or file gone everywhere | 10 seconds for pages, 5 minutes for files at the edge |

If the allowed downtime of a month is used up, only work on reliability is released until the month ends.

### 3.9 How the company runs it

One person can hold several roles, except where a second person is needed.

| Role | Owns | Note |
| --- | --- | --- |
| Product owner | Section 14, order of stages, pilot targets | |
| Technical lead | Rules of section 4, gates, shared lists | |
| Lead for trust and safety | Queues, reason codes, word lists, samples of decisions | |
| Privacy and grievance officers | Data rights, complaints, letters to authorities | Named on the site (X-11) |
| Person on call and a deputy | Alarms, incidents, first hour | |
| Finance | Plans, refunds, tax | From stage 7 |

Fixed dates: queues each week, trust report each month, access of staff and a restore each three months, practice of a data incident each half year, outside security test and the audit of dark patterns each year.

## 4. Rules for working side by side

These rules make the graph work. The script in S0-03 checks 4.1, 4.2 and 4.5.

**4.1 One task owns a file at a time.** Two tasks that may run together never list the same file. Section 16 shows the order for each file with several tasks.

**4.2 Shared lists change only in contract tasks:** S1-11 and S1-12, then S4-01, S6-01, S7-01. The lists are: `errors.ts`, `settings.ts`, `templates.ts`, `state-rules.ts`, `db-types.ts`, `lib/types.ts`, `lib/text.ts`, `lib/field-text.ts`, the package files and `pnpm-lock.yaml`. The few other tasks that touch one of them have it on their card.

**4.3 If you need a file that is not on your card,** do not edit it. In this order: put the code into a new file of your own; ask the task that owns the file to add it; or change the graph, add the dependency, and run the plan check again.

**4.4 Generated files are never merged by hand.** `db-types.ts` and `pnpm-lock.yaml` are made again after the merge.

**4.5 Migrations** are written only by the tasks in section 3.4, only add, and are never edited after the merge. Removing a column takes two releases: first stop using it, then remove it.

**4.6 One branch for each task,** named after it, for example `s2-09-live-rules`. It starts from main, takes main in every day, and is merged by one person at a time through a queue. Tasks of size L are merged in two or three parts behind a switch, not in one.

**4.7 Answers of the API only grow** until the screen that uses them is merged. An old field goes in the next contract task.

**4.8 A behaviour that can hurt gets a switch** in settings, with the old way for one release. The cards name them.

**4.9 Tests go with the task, in its own test file.** Shared helpers: `help.ts` belongs to S0-04 and S1-14. `make.ts` belongs to S0-04, then S2-09, then S2-12. `demo.ts` belongs to S2-09, then S3-18. Everybody else writes a small helper in their own file.

**4.10 Documents.** Until S4-12 no task edits `docs/`, except files that its card creates. Each task leaves a short note `docs/changes/<task>.md` with what changed. S4-12 folds them in. After that, a change of behaviour changes its document in the same step.

**4.11 Styles.** `ui.module.css` belongs to S3-12. New styles go into a style file of the page.

**4.12 Urgent repair of the live site.** Branch from the version that is live, change as little as possible, release, and merge into main at once. The task that owns the file takes main in before it goes on.

**4.13 A task is done when:** its tests and the whole set are green, the "done" line is true, texts exist in both languages, private data is in no log, the note is written, the register shows the finding as closed with the test that proves it, and another person has read the change.

## 5. Stages and graph

### 5.1 The whole road

```mermaid
flowchart LR
  S0["Stage 0: Ground"]
  S1["Stage 1: Split"]
  S2["Stage 2: Server repairs"]
  S3["Stage 3: Screens"]
  S4["Stage 4: Speed and safety at scale"]
  S5["Stage 5: Pilot and opening"]
  S6["Stage 6: Growth"]
  S7["Stage 7: Money and reach"]
  G0{{"G0"}}
  G1{{"G1"}}
  G2{{"G2"}}
  G3{{"G3"}}
  G4{{"G4"}}
  G5{{"G5"}}
  G6{{"G6"}}
  X1["Outside work X-01 to X-05, X-07, X-10 to X-12, X-14"]
  X2["Outside work X-06, X-07, X-13"]
  X3["Outside work X-04, X-05, X-08, X-09, X-13"]
  X4["Outside work X-15"]
  S0 --> G0 --> S1 --> G1
  G1 --> S2 --> G2 --> G3
  G1 --> S3 --> G3
  S2 -->|screen by screen| S3
  G3 --> S4 --> G4 --> S5 --> G5
  G4 --> S6 --> G6 --> S7
  X1 -.-> S5
  X2 -.-> S6
  X3 -.-> S7
  X4 -.-> S3
```

Stage 3 may start each screen as soon as its own server tasks are merged. It does not wait for the whole of stage 2. The gate G3 waits for both.

| Stage | Tasks | Purpose | Tasks in the widest step |
| --- | --- | --- | --- |
| 0 Ground | 5 | Know the present state, decide, and make the checks compulsory | 5 |
| 1 Split | 14 | Same behaviour, smaller files, shared lists and one migration | 13 |
| 2 Server repairs | 34 | Make every promise true on the server | 13 |
| 3 Screens | 18 | Bring the repairs to people, on a phone and in Hindi | 10 |
| 4 Speed and safety at scale | 13 | Prepared search, caching, shared files, row rules, recovery | 3 |
| 5 Pilot and opening | 9 | Real hosting, drills, outside tests, 100 listings, Raipur | 4 |
| 6 Growth | 14 | Filters, projects, offices, installed site, locality reviews | 8 |
| 7 Money and reach | 12 | Payments, partners, official records, the next state | 8 |

### 5.2 Order inside each stage

"Step 1" can start as soon as the stage opens. A task of step 2 waits for at least one task of step 1, and so on. Tasks in the same step never share a file.

#### Stage 0: Ground

Opens at once.

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S0-01 Baseline run | S | - |
| 1 | S0-02 Owner decisions | S | - |
| 1 | S0-03 Checks on every change | S | - |
| 1 | S0-04 Test tools that can be trusted | M | - |
| 1 | S0-05 Settings that start safely | S | - |

#### Stage 1: Split

Opens task by task when S0-03 and S0-04 are merged.

```mermaid
flowchart LR
  S1_01["S1-01 Split the staff module"]
  S1_02["S1-02 Split the conversations module"]
  S1_03["S1-03 Split the offers module"]
  S1_04["S1-04 Split the identity module"]
  S1_05["S1-05 Split the commerce and trust modules"]
  S1_06["S1-06 Split the search module"]
  S1_07["S1-07 Split the scheduled work"]
  S1_08["S1-08 Split the large account screens"]
  S1_09["S1-09 Split the staff console"]
  S1_10["S1-10 Split the property page"]
  S1_11["S1-11 Migration 009, all database changes for stage 2"]
  S1_12["S1-12 Shared lists for stages 2 and 3"]
  S1_14["S1-14 Split the tests the same way"]
  S1_13["S1-13 One gate for every request"]
  S1_11 --> S1_13
  S1_12 --> S1_13
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S1-01 Split the staff module | L | S0-03, S0-04 |
| 1 | S1-02 Split the conversations module | M | S0-03, S0-04 |
| 1 | S1-03 Split the offers module | M | S0-03, S0-04 |
| 1 | S1-04 Split the identity module | M | S0-03, S0-04 |
| 1 | S1-05 Split the commerce and trust modules | M | S0-03, S0-04 |
| 1 | S1-06 Split the search module | S | S0-03, S0-04 |
| 1 | S1-07 Split the scheduled work | M | S0-03, S0-04 |
| 1 | S1-08 Split the large account screens | L | S0-03, S0-04 |
| 1 | S1-09 Split the staff console | M | S0-03, S0-04 |
| 1 | S1-10 Split the property page | S | S0-03, S0-04 |
| 1 | S1-11 Migration 009, all database changes for stage 2 | M | S0-02, S0-04 |
| 1 | S1-12 Shared lists for stages 2 and 3 | M | S0-02 |
| 1 | S1-14 Split the tests the same way | M | S0-04 |
| 2 | S1-13 One gate for every request | M | S0-04, S0-05, S1-11, S1-12 |

#### Stage 2: Server repairs

Opens with G1.

```mermaid
flowchart LR
  S2_01["S2-01 First administrator, roles and recovery"]
  S2_03["S2-03 Private chats and papers only with a case"]
  S2_11["S2-11 Words that must not be published"]
  S2_15["S2-15 Messages that really go out"]
  S2_30["S2-30 Reading files safely"]
  S2_31["S2-31 Uploading, keeping and taking down files"]
  S2_06["S2-06 Queues, claims and the audit log"]
  S2_09["S2-09 The rules that make an offer live"]
  S2_16["S2-16 The work queue"]
  S2_19["S2-19 Sign-in and sessions"]
  S2_23["S2-23 Notices, blocks and browser notices"]
  S2_29["S2-29 Requests to lawyers and surveyors"]
  S2_02["S2-02 Restriction, bans and the road back"]
  S2_04["S2-04 Decisions on papers and identity"]
  S2_05["S2-05 Staff workspace for one property"]
  S2_12["S2-12 Matching places and properties"]
  S2_13["S2-13 Proof of the right to sell"]
  S2_17["S2-17 Reminders, alerts, prices and signals"]
  S2_18["S2-18 Keeping and deleting data"]
  S2_20["S2-20 Contacts and profile"]
  S2_22["S2-22 What the public may see"]
  S2_24["S2-24 Calls and live connections"]
  S2_25["S2-25 Visits, reviews and seller pages"]
  S2_26["S2-26 Chats, messages and lists"]
  S2_32["S2-32 Looking at pictures before they are public"]
  S2_07["S2-07 Corrections and staff visits"]
  S2_08["S2-08 Places and opening a state"]
  S2_10["S2-10 Editing, closing and selling"]
  S2_14["S2-14 Merging and separating"]
  S2_21["S2-21 Download, correction, consent and deletion"]
  S2_27["S2-27 Live checks for land"]
  S2_28["S2-28 Complaints"]
  S2_33["S2-33 Search answers that are right"]
  S2_34["S2-34 Backup and restore"]
  S2_31 --> S2_06
  S2_11 --> S2_09
  S2_15 --> S2_16
  S2_15 --> S2_19
  S2_15 --> S2_23
  S2_15 --> S2_29
  S2_01 --> S2_02
  S2_09 --> S2_02
  S2_19 --> S2_02
  S2_09 --> S2_04
  S2_09 --> S2_05
  S2_31 --> S2_05
  S2_09 --> S2_12
  S2_09 --> S2_13
  S2_15 --> S2_13
  S2_16 --> S2_17
  S2_16 --> S2_18
  S2_31 --> S2_18
  S2_11 --> S2_20
  S2_19 --> S2_20
  S2_09 --> S2_22
  S2_23 --> S2_24
  S2_11 --> S2_25
  S2_23 --> S2_25
  S2_23 --> S2_26
  S2_16 --> S2_32
  S2_30 --> S2_32
  S2_31 --> S2_32
  S2_09 --> S2_07
  S2_12 --> S2_07
  S2_09 --> S2_08
  S2_12 --> S2_08
  S2_09 --> S2_10
  S2_12 --> S2_10
  S2_09 --> S2_14
  S2_12 --> S2_14
  S2_18 --> S2_21
  S2_19 --> S2_21
  S2_22 --> S2_21
  S2_09 --> S2_27
  S2_24 --> S2_27
  S2_02 --> S2_28
  S2_15 --> S2_28
  S2_22 --> S2_33
  S2_18 --> S2_34
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S2-01 First administrator, roles and recovery | M | - |
| 1 | S2-03 Private chats and papers only with a case | M | - |
| 1 | S2-11 Words that must not be published | M | - |
| 1 | S2-15 Messages that really go out | M | - |
| 1 | S2-30 Reading files safely | L | - |
| 1 | S2-31 Uploading, keeping and taking down files | L | - |
| 2 | S2-06 Queues, claims and the audit log | M | S2-31 |
| 2 | S2-09 The rules that make an offer live | L | S2-11 |
| 2 | S2-16 The work queue | L | S2-15 |
| 2 | S2-19 Sign-in and sessions | L | S2-15 |
| 2 | S2-23 Notices, blocks and browser notices | S | S2-15 |
| 2 | S2-29 Requests to lawyers and surveyors | S | S2-15 |
| 3 | S2-02 Restriction, bans and the road back | M | S2-01, S2-09, S2-19 |
| 3 | S2-04 Decisions on papers and identity | M | S2-09 |
| 3 | S2-05 Staff workspace for one property | L | S2-09, S2-31 |
| 3 | S2-12 Matching places and properties | L | S2-09 |
| 3 | S2-13 Proof of the right to sell | M | S2-09, S2-15 |
| 3 | S2-17 Reminders, alerts, prices and signals | M | S2-16 |
| 3 | S2-18 Keeping and deleting data | L | S2-16, S2-31 |
| 3 | S2-20 Contacts and profile | M | S2-11, S2-19 |
| 3 | S2-22 What the public may see | M | S2-09 |
| 3 | S2-24 Calls and live connections | L | S2-23 |
| 3 | S2-25 Visits, reviews and seller pages | M | S2-11, S2-23 |
| 3 | S2-26 Chats, messages and lists | M | S2-23 |
| 3 | S2-32 Looking at pictures before they are public | L | S2-16, S2-30, S2-31 |
| 4 | S2-07 Corrections and staff visits | M | S2-09, S2-12 |
| 4 | S2-08 Places and opening a state | L | S2-09, S2-12 |
| 4 | S2-10 Editing, closing and selling | M | S2-09, S2-12 |
| 4 | S2-14 Merging and separating | M | S2-09, S2-12 |
| 4 | S2-21 Download, correction, consent and deletion | L | S2-18, S2-19, S2-22 |
| 4 | S2-27 Live checks for land | L | S2-09, S2-24 |
| 4 | S2-28 Complaints | M | S2-02, S2-15 |
| 4 | S2-33 Search answers that are right | M | S2-22 |
| 4 | S2-34 Backup and restore | L | S2-18 |

#### Stage 3: Screens

Opens with G1, each task when its server tasks are merged.

```mermaid
flowchart LR
  S3_03["S3-03 Calls on every page"]
  S3_05["S3-05 Photos, videos and papers of an offer"]
  S3_13["S3-13 Map"]
  S3_14["S3-14 Forms and errors in both languages"]
  S3_16["S3-16 Photo viewer and cards"]
  S3_17["S3-17 Public pages and texts"]
  S3_01["S3-01 Offer page of the seller"]
  S3_02["S3-02 Settings of the account"]
  S3_04["S3-04 Chats and visits"]
  S3_06["S3-06 Other account pages"]
  S3_07["S3-07 Staff console and workspace"]
  S3_08["S3-08 Staff administration"]
  S3_09["S3-09 Listing form"]
  S3_10["S3-10 Property page"]
  S3_12["S3-12 Page frame"]
  S3_15["S3-15 Sign-in, reports and legal pages"]
  S3_11["S3-11 Search page"]
  S3_18["S3-18 Journeys on a phone and in Hindi"]
  S3_14 --> S3_01
  S3_14 --> S3_02
  S3_14 --> S3_04
  S3_14 --> S3_06
  S3_14 --> S3_07
  S3_14 --> S3_08
  S3_14 --> S3_09
  S3_14 --> S3_10
  S3_03 --> S3_12
  S3_14 --> S3_15
  S3_12 --> S3_11
  S3_13 --> S3_11
  S3_01 --> S3_18
  S3_02 --> S3_18
  S3_04 --> S3_18
  S3_05 --> S3_18
  S3_06 --> S3_18
  S3_07 --> S3_18
  S3_08 --> S3_18
  S3_09 --> S3_18
  S3_10 --> S3_18
  S3_11 --> S3_18
  S3_15 --> S3_18
  S3_16 --> S3_18
  S3_17 --> S3_18
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S3-03 Calls on every page | M | S2-24 |
| 1 | S3-05 Photos, videos and papers of an offer | M | S2-30, S2-31, S2-32 |
| 1 | S3-13 Map | L | S2-22, X-15 |
| 1 | S3-14 Forms and errors in both languages | M | - |
| 1 | S3-16 Photo viewer and cards | M | - |
| 1 | S3-17 Public pages and texts | M | S2-08, S2-09, S2-12, S2-17, S2-25, S2-33, S2-23 |
| 2 | S3-01 Offer page of the seller | L | S2-04, S2-07, S2-10, S2-13, S2-27, S2-30, S3-14 |
| 2 | S3-02 Settings of the account | L | S2-01, S2-20, S2-21, S2-23, S3-14 |
| 2 | S3-04 Chats and visits | L | S2-25, S2-26, S3-14 |
| 2 | S3-06 Other account pages | M | S2-13, S2-23, S2-26, S2-28, S2-29, S3-14 |
| 2 | S3-07 Staff console and workspace | L | S2-02, S2-03, S2-04, S2-05, S2-06, S2-07, S2-14, S2-27, S3-14 |
| 2 | S3-08 Staff administration | M | S2-01, S2-02, S2-06, S2-08, S2-21, S2-29, S3-14 |
| 2 | S3-09 Listing form | L | S2-12, S3-14 |
| 2 | S3-10 Property page | L | S2-17, S2-22, S2-25, S2-26, S3-14 |
| 2 | S3-12 Page frame | M | S2-23, S3-03 |
| 2 | S3-15 Sign-in, reports and legal pages | L | S2-02, S2-19, S2-28, S3-14 |
| 3 | S3-11 Search page | L | S2-33, S3-12, S3-13 |
| 4 | S3-18 Journeys on a phone and in Hindi | L | S3-01, S3-02, S3-04, S3-05, S3-06, S3-07, S3-08, S3-09, S3-10, S3-11, S3-15, S3-16, S3-17 |

#### Stage 4: Speed and safety at scale

Opens with G3.

```mermaid
flowchart LR
  S4_01["S4-01 Migration 010 and shared lists for stage 4"]
  S4_02["S4-02 Fast search with words"]
  S4_04["S4-04 Live connections at scale"]
  S4_08["S4-08 Files in shared storage"]
  S4_03["S4-03 Cached public pages"]
  S4_07["S4-07 Servers that can grow"]
  S4_13["S4-13 Watching the service"]
  S4_05["S4-05 Row rules on all private tables"]
  S4_06["S4-06 Found by search engines, shown when shared"]
  S4_09["S4-09 Less than five minutes of loss"]
  S4_10["S4-10 Page policy without open doors"]
  S4_11["S4-11 Proof of speed"]
  S4_12["S4-12 Documents that match the product"]
  S4_01 --> S4_02
  S4_01 --> S4_04
  S4_01 --> S4_08
  S4_02 --> S4_03
  S4_01 --> S4_07
  S4_08 --> S4_07
  S4_01 --> S4_13
  S4_02 --> S4_13
  S4_02 --> S4_05
  S4_03 --> S4_05
  S4_04 --> S4_05
  S4_08 --> S4_05
  S4_13 --> S4_05
  S4_02 --> S4_06
  S4_03 --> S4_06
  S4_07 --> S4_09
  S4_08 --> S4_09
  S4_06 --> S4_10
  S4_07 --> S4_10
  S4_02 --> S4_11
  S4_03 --> S4_11
  S4_04 --> S4_11
  S4_05 --> S4_11
  S4_07 --> S4_11
  S4_08 --> S4_11
  S4_10 --> S4_11
  S4_05 --> S4_12
  S4_06 --> S4_12
  S4_07 --> S4_12
  S4_09 --> S4_12
  S4_10 --> S4_12
  S4_11 --> S4_12
  S4_13 --> S4_12
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S4-01 Migration 010 and shared lists for stage 4 | S | - |
| 2 | S4-02 Fast search with words | L | S4-01 |
| 2 | S4-04 Live connections at scale | M | S4-01 |
| 2 | S4-08 Files in shared storage | L | S4-01 |
| 3 | S4-03 Cached public pages | L | S4-02 |
| 3 | S4-07 Servers that can grow | L | S4-01, S4-08 |
| 3 | S4-13 Watching the service | M | S4-01, S4-02 |
| 4 | S4-05 Row rules on all private tables | L | S4-02, S4-03, S4-04, S4-08, S4-13 |
| 4 | S4-06 Found by search engines, shown when shared | L | S4-02, S4-03 |
| 4 | S4-09 Less than five minutes of loss | M | S4-07, S4-08 |
| 5 | S4-10 Page policy without open doors | M | S4-06, S4-07 |
| 6 | S4-11 Proof of speed | L | S4-02, S4-03, S4-04, S4-05, S4-07, S4-08, S4-10 |
| 7 | S4-12 Documents that match the product | M | S4-05, S4-06, S4-07, S4-09, S4-10, S4-11, S4-13 |

#### Stage 5: Pilot and opening

Opens with G4.

```mermaid
flowchart LR
  S5_01["S5-01 Staging and production"]
  S5_02["S5-02 Full rehearsal from an empty database"]
  S5_03["S5-03 Recovery drill"]
  S5_05["S5-05 Accessibility and phones"]
  S5_06["S5-06 Legal texts and state rules"]
  S5_04["S5-04 Outside security test"]
  S5_07["S5-07 First hundred real listings"]
  S5_08["S5-08 Closed pilot"]
  S5_09["S5-09 Public opening in Raipur"]
  S5_01 --> S5_02
  S5_01 --> S5_03
  S5_01 --> S5_05
  S5_01 --> S5_06
  S5_01 --> S5_04
  S5_02 --> S5_04
  S5_02 --> S5_07
  S5_06 --> S5_07
  S5_03 --> S5_08
  S5_04 --> S5_08
  S5_05 --> S5_08
  S5_07 --> S5_08
  S5_08 --> S5_09
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S5-01 Staging and production | L | S4-07, S4-08, S4-09, X-01, X-03 |
| 2 | S5-02 Full rehearsal from an empty database | M | S5-01, X-02, X-11 |
| 2 | S5-03 Recovery drill | M | S5-01 |
| 2 | S5-05 Accessibility and phones | M | S5-01, X-10 |
| 2 | S5-06 Legal texts and state rules | M | S5-01, X-04, X-05, X-12 |
| 3 | S5-04 Outside security test | L | S5-01, S5-02, X-10 |
| 3 | S5-07 First hundred real listings | L | S5-02, S5-06, X-07, X-14 |
| 4 | S5-08 Closed pilot | L | S5-03, S5-04, S5-05, S5-07 |
| 5 | S5-09 Public opening in Raipur | S | S5-08, S4-12 |

#### Stage 6: Growth

Opens with G4. New features reach the public only after G5.

```mermaid
flowchart LR
  S6_01["S6-01 Migration 012 and shared lists for stage 6"]
  S6_02["S6-02 More filters"]
  S6_03["S6-03 Projects with unit types"]
  S6_05["S6-05 Organisations and teams"]
  S6_08["S6-08 Installed on the phone"]
  S6_10["S6-10 Reviews of a locality"]
  S6_11["S6-11 Checks that scale"]
  S6_12["S6-12 Videos and iPhone photos"]
  S6_13["S6-13 Landmarks and travel time"]
  S6_04["S6-04 Facts for shops and offices"]
  S6_06["S6-06 Many listings at once"]
  S6_07["S6-07 Leads and results for sellers"]
  S6_14["S6-14 Linked accounts"]
  S6_09["S6-09 Reasons to come back"]
  S6_01 --> S6_02
  S6_01 --> S6_03
  S6_01 --> S6_05
  S6_01 --> S6_08
  S6_01 --> S6_10
  S6_01 --> S6_11
  S6_01 --> S6_12
  S6_01 --> S6_13
  S6_03 --> S6_04
  S6_03 --> S6_06
  S6_05 --> S6_06
  S6_05 --> S6_07
  S6_11 --> S6_14
  S6_02 --> S6_09
  S6_04 --> S6_09
  S6_08 --> S6_09
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S6-01 Migration 012 and shared lists for stage 6 | M | - |
| 2 | S6-02 More filters | M | S6-01 |
| 2 | S6-03 Projects with unit types | L | S6-01 |
| 2 | S6-05 Organisations and teams | L | S6-01 |
| 2 | S6-08 Installed on the phone | M | S6-01 |
| 2 | S6-10 Reviews of a locality | L | S6-01 |
| 2 | S6-11 Checks that scale | L | S6-01, X-06, X-13 |
| 2 | S6-12 Videos and iPhone photos | L | S6-01 |
| 2 | S6-13 Landmarks and travel time | M | S6-01, X-07 |
| 3 | S6-04 Facts for shops and offices | M | S6-03 |
| 3 | S6-06 Many listings at once | L | S6-03, S6-05 |
| 3 | S6-07 Leads and results for sellers | L | S6-05 |
| 3 | S6-14 Linked accounts | M | S6-11 |
| 4 | S6-09 Reasons to come back | L | S6-02, S6-04, S6-08 |

#### Stage 7: Money and reach

Opens with G6.

```mermaid
flowchart LR
  S7_01["S7-01 Migration 013 and shared lists for stage 7"]
  S7_02["S7-02 Payments, invoices and refunds"]
  S7_03["S7-03 Calls to ordinary phones"]
  S7_04["S7-04 Land records from a source"]
  S7_07["S7-07 Registered prices and price history"]
  S7_08["S7-08 Three-dimensional scans"]
  S7_09["S7-09 The next state"]
  S7_11["S7-11 Interface for partners"]
  S7_12["S7-12 Numbers for decisions"]
  S7_05["S7-05 Adverts that count honestly"]
  S7_06["S7-06 Rent papers and shared living"]
  S7_10["S7-10 Room for ten million properties"]
  S7_01 --> S7_02
  S7_01 --> S7_03
  S7_01 --> S7_04
  S7_01 --> S7_07
  S7_01 --> S7_08
  S7_01 --> S7_09
  S7_01 --> S7_11
  S7_01 --> S7_12
  S7_02 --> S7_05
  S7_02 --> S7_06
  S7_02 --> S7_10
  S7_03 --> S7_10
  S7_04 --> S7_10
  S7_05 --> S7_10
  S7_06 --> S7_10
  S7_07 --> S7_10
```

| Step | Task | Size | Waits for |
| --- | --- | --- | --- |
| 1 | S7-01 Migration 013 and shared lists for stage 7 | M | - |
| 2 | S7-02 Payments, invoices and refunds | L | S7-01, X-09 |
| 2 | S7-03 Calls to ordinary phones | M | S7-01, X-08 |
| 2 | S7-04 Land records from a source | M | S7-01, X-13 |
| 2 | S7-07 Registered prices and price history | M | S7-01, X-13 |
| 2 | S7-08 Three-dimensional scans | M | S7-01 |
| 2 | S7-09 The next state | L | S7-01, X-04, X-05, X-07, X-11, X-14 |
| 2 | S7-11 Interface for partners | L | S7-01 |
| 2 | S7-12 Numbers for decisions | M | S7-01 |
| 3 | S7-05 Adverts that count honestly | M | S7-02 |
| 3 | S7-06 Rent papers and shared living | L | S7-02, X-04 |
| 4 | S7-10 Room for ten million properties | L | S7-02, S7-03, S7-04, S7-05, S7-06, S7-07 |

### 5.3 The longest chain

To the public opening (G5). Together 64 of 250 size points, so at least 74% of the work up to the opening can run beside it.

1. S0-04 Test tools that can be trusted (M)
2. S1-01 Split the staff module (L)
3. S2-15 Messages that really go out (M)
4. S2-16 The work queue (L)
5. S2-18 Keeping and deleting data (L)
6. S2-21 Download, correction, consent and deletion (L)
7. S3-02 Settings of the account (L)
8. S3-18 Journeys on a phone and in Hindi (L)
9. S4-01 Migration 010 and shared lists for stage 4 (S)
10. S4-02 Fast search with words (L)
11. S4-03 Cached public pages (L)
12. S4-06 Found by search engines, shown when shared (L)
13. S4-10 Page policy without open doors (M)
14. S4-11 Proof of speed (L)
15. S4-12 Documents that match the product (M)
16. S5-01 Staging and production (L)
17. S5-02 Full rehearsal from an empty database (M)
18. S5-04 Outside security test (L)
19. S5-08 Closed pilot (L)
20. S5-09 Public opening in Raipur (S)

A delay in one of these moves the opening. Give them to the most experienced people, and start them first.

### 5.4 Lanes for a team

Each lane is one or two people who stay in one part of the code. The order inside a lane follows the graph.

| Lane | Tasks |
| --- | --- |
| Staff and trust | S2-01, S2-03, S2-06, S2-04, S2-05, S2-02, S2-07, S2-28, S3-07, S3-08 |
| Listings and matching | S2-11, S2-09, S2-12, S2-13, S2-10, S2-14, S2-08, S2-27, S3-01, S3-09 |
| Accounts and privacy | S2-19, S2-23, S2-20, S2-22, S2-21, S3-02, S3-15 |
| Messages, calls and jobs | S2-15, S2-16, S2-29, S2-17, S2-18, S2-24, S2-25, S2-26, S3-03, S3-04, S3-06 |
| Files | S2-30, S2-31, S2-32, S3-05, S3-16, S4-08, S6-12 |
| Search, map and public pages | S2-33, S3-13, S3-14, S3-17, S3-10, S3-12, S3-11, S4-02, S4-03, S4-06 |
| Running | S0-03, S0-04, S0-05, S1-13, S2-34, S4-04, S4-07, S4-13, S4-05, S4-09, S4-10, S4-11, S5-01, S5-03 |

The splits of stage 1 are shared out by free hands, one each. Contract tasks belong to the technical lead. S3-18 is done by everybody together.

With one or two developers, follow the steps from left to right and ignore the lanes. With more than eight, stage 1 and stage 2 still hold enough separate files. The limit is then the review of changes, not the graph.

## 6. Task cards

"Waits for" names tasks inside the plan and outside work (X). A plus sign marks a new file. "Way back" says how to undo the task.

### Stage 0: Ground

#### S0-01 Baseline run

**Goal:** Know what works today, so later failures are clearly caused by new work.

**Size** S. **Waits for** nothing. **Findings** none, preparation.

**Files**

- `docs/`: `+14-baseline.md`

**Steps**

- Run lint, types, tests, build and the browser tests once on a clean copy of commit 6f4d437, and write down every result with its time.
- Note the numbers of the home, search and property pages: size, time to first content, number of database queries.
- Follow the empty-database path by hand (migrate, prepare, admin, first reviewer) and record where it stops. ADM-01 predicts that it stops at the first role.

**Test:** None. This is a record.

**Done:** The file lists each command, its result and each known failure with its register number.

**Way back:** Delete the file.

#### S0-02 Owner decisions

**Goal:** Close the questions that change the database or the screens before anyone builds on them.

**Size** S. **Waits for** nothing. **Findings** none, preparation.

**Files**

- `docs/`: `+15-decisions.md`

**Steps**

- Copy the eight decisions of section 14.1. Then go through section 14.2, and take the recommended answer or write another one.
- For each, note the date, the person who decided, and what would make us look at it again.

**Test:** None.

**Done:** No decision marked "before stage 1" is open.

**Way back:** Decisions are changed by a new dated entry, never by editing the old one.

#### S0-03 Checks on every change

**Goal:** Nothing is merged unless the checks pass.

**Size** S. **Waits for** nothing. **Findings** OPS-04.

**Files**

- `.github/workflows/`: `check.yml`
- top folder: `package.json`
- `apps/web/`: `playwright.config.ts`
- `.github/`: `+CODEOWNERS`, `+pull_request_template.md`
- `scripts/`: `+check-borders.mjs`, `+check-plan-files.mjs`

**Steps**

- Run on each pull request and on the main branch. Job one: lint, types, tests, build. Job two: browser tests against the built site. Job three: known weak packages (development packages too) and secrets in the history.
- Add a check of module borders: a module may import another module only through its thin main file, and nothing in src imports from a test.
- Add a check that compares the changed files of a branch with the file list of its task, and fails on a file that belongs to another open task.
- Protect the main branch: green checks, one review, up to date with main, no direct changes.

**Test:** Open a branch with one broken test and see that it cannot be merged.

**Done:** All three jobs are compulsory and green on main.

**Way back:** Turn off the branch rule. The workflow file can stay.

#### S0-04 Test tools that can be trusted

**Goal:** Later tasks can rely on the tests, and two test runs can work side by side.

**Size** M. **Waits for** nothing. **Findings** OPS-05.

**Files**

- top folder: `vitest.config.ts`
- `apps/server/test/`: `help.ts`, `make.ts`, `setup.ts`, `crash.test.ts`, `database.test.ts`, `backup.test.ts`, `+real-switches.test.ts`
- `apps/web/lib/`: `copy.test.ts`
- `apps/web/e2e/`: `inspect.ts`, `stack.ts`, `sign-in.setup.ts`
- `database/tests/`: `+004_application_test.sql`, `+005_complaint_chat_test.sql`, `+006_staff_passkey_test.sql`, `+007_papers_and_signals_test.sql`, `+008_launch_readiness_test.sql`

**Steps**

- Add rule tests for migrations 004 to 008, and let the database test find rule files by name instead of a fixed count of three.
- Give the crash test and the browser tests free ports, and show the error output of the programs they start.
- Compare every table after a restore, not six.
- Add one test file that runs with STAFF_PASSKEY and READ_PICTURES on, as in production.
- Make the text check of copy.test.ts look at every Hindi text for length, digits and missing parts.
- Let make.ts create an account in each state, a frozen property, a removed offer and a staff member with each role.

**Test:** The new tests themselves. Run the whole set twice at the same time on one machine.

**Done:** No fixed port is left, and the rule tests cover 001 to 008.

**Way back:** Tests only. Take the change back.

#### S0-05 Settings that start safely

**Goal:** The example settings start the programs, and unsafe settings stop them with a clear list.

**Size** S. **Waits for** nothing. **Findings** OPS-01, OPS-02, ACC-04.

**Files**

- `apps/server/src/`: `env.ts`, `dev.ts`
- `deploy/`: `site.env.example`
- `apps/server/`: `package.json`
- top folder: `pnpm-lock.yaml`
- `apps/server/test/`: `senders.test.ts`, `+env.test.ts`

**Steps**

- Treat an empty value as not set. NODE_ENV has no default. The development inbox opens only with DEV_INBOX=on, which production refuses.
- In production require: PROXY_HOPS of at least 1, both browser-notice keys or none, a separate BACKUP_DIR, a payment secret if fees are on, METRICS_TOKEN, and MAP_SUPPLIER with MAP_KEY (D-15). MAP_STYLE goes.
- Print all problems at once, with the name of each setting and what is expected.
- Add the PDF reader package here, so the lock file does not change again before stage 4.

**Test:** Load the example file as it is. Try each missing or wrong value once.

**Done:** The example file with only the required secrets filled in starts the API, the worker and the site.

**Way back:** Take the change back. No data is touched.

### Stage 1: Split

#### S1-01 Split the staff module

**Goal:** Seventeen later changes can work on staff functions without touching the same file.

**Size** L. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `staff.ts`
- `apps/server/src/modules/staff/`: `+shared.ts`, `+queues.ts`, `+offers.ts`, `+matches.ts`, `+accounts.ts`, `+roles.ts`, `+approvals.ts`, `+verifications.ts`, `+authority.ts`, `+papers.ts`, `+signals.ts`, `+visits.ts`, `+live-video.ts`, `+corrections.ts`, `+data-requests.ts`, `+access.ts`, `+state-rules.ts`, `+audit.ts`, `+workspace.ts`, `+places.ts`

**Steps**

- Move code only. No changed names, no changed queries. staff.ts keeps its exports and registers each part.
- workspace.ts and places.ts start empty but are registered, so no later task needs staff.ts.

**Test:** The whole existing set, unchanged. Compare the list of routes before and after.

**Done:** staff.ts holds only imports and registrations, and the route list is identical.

**Way back:** Take the change back.

#### S1-02 Split the conversations module

**Goal:** Chat, calls, visits and reviews can change side by side.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `conversations.ts`
- `apps/server/src/modules/conversations/`: `+shared.ts`, `+chats.ts`, `+messages.ts`, `+calls.ts`, `+recording.ts`, `+visits.ts`, `+reviews.ts`, `+sellers.ts`

**Steps**

- Move code only. Keep markRead, messageInput and saveMessage exported from conversations.ts, because the live socket uses them.

**Test:** The existing set, unchanged.

**Done:** Same routes, same exports.

**Way back:** Take the change back.

#### S1-03 Split the offers module

**Goal:** Creating, editing, proving and booking can change side by side.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `offers.ts`
- `apps/server/src/modules/offers/`: `+shared.ts`, `+list.ts`, `+create.ts`, `+lifecycle.ts`, `+authority.ts`, `+papers.ts`, `+appointments.ts`

**Steps**

- Move code only. Keep ownOffer exported from offers.ts, because media and trust use it.

**Test:** The existing set, unchanged.

**Done:** Same routes, same exports.

**Way back:** Take the change back.

#### S1-04 Split the identity module

**Goal:** Sign-in, contacts, consent, export and deletion can change side by side.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `identity.ts`
- `apps/server/src/modules/identity/`: `+shared.ts`, `+sign-in.ts`, `+sessions.ts`, `+profile.ts`, `+contacts.ts`, `+consents.ts`, `+export.ts`, `+nominee.ts`, `+notices.ts`, `+deletion.ts`, `+blocks.ts`

**Steps**

- Move code only. contacts.ts starts empty but registered. Keep accountOf, contact, ownContact and startSession exported from identity.ts.

**Test:** The existing set, unchanged.

**Done:** Same routes, same exports.

**Way back:** Take the change back.

#### S1-05 Split the commerce and trust modules

**Goal:** Payments, adverts, experts, complaints and appeals can change side by side.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `commerce.ts`, `trust.ts`
- `apps/server/src/modules/commerce/`: `+features.ts`, `+plans.ts`, `+payments.ts`, `+campaigns.ts`, `+professionals.ts`, `+land-record.ts`, `+trust-report.ts`, `+push.ts`
- `apps/server/src/modules/trust/`: `+complaints.ts`, `+appeals.ts`, `+shared.ts`

**Steps**

- Move code only. Keep pickAdvert exported from commerce.ts, because search uses it.

**Test:** The existing set, unchanged.

**Done:** Same routes, same exports.

**Way back:** Take the change back.

#### S1-06 Split the search module

**Goal:** Filters, the main query, saved items and the site list can change side by side.

**Size** S. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `search.ts`
- `apps/server/src/modules/search/`: `+filters.ts`, `+query.ts`, `+routes.ts`, `+saved.ts`, `+comparison.ts`, `+searches.ts`, `+sitemap.ts`

**Steps**

- Move code only.

**Test:** The existing set, unchanged.

**Done:** Same routes, same exports.

**Way back:** Take the change back.

#### S1-07 Split the scheduled work

**Goal:** Each scheduled job has its own file.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/server/src/`: `clock.ts`
- `apps/server/src/clock/`: `+availability.ts`, `+checks.ts`, `+complaints.ts`, `+duties.ts`, `+incidents.ts`, `+deletions.ts`, `+files.ts`, `+on-call.ts`, `+notices.ts`, `+alerts.ts`, `+visits.ts`, `+calls.ts`, `+refunds.ts`, `+retention.ts`, `+signals.ts`, `+prices.ts`, `+trust-report.ts`

**Steps**

- Move code only. clock.ts keeps tick and passes on every export that the tests use.

**Test:** The existing set, unchanged.

**Done:** Same order of jobs in tick.

**Way back:** Take the change back.

#### S1-08 Split the large account screens

**Goal:** The offer, settings and chat pages can change part by part.

**Size** L. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/web/app/[lang]/account/sections/`: `offer.tsx`, `settings.tsx`, `chat.tsx`
- `apps/web/app/[lang]/account/sections/offer/`: `+steps.tsx`, `+proof.tsx`, `+terms.tsx`, `+owner.tsx`, `+video-check.tsx`, `+checklist.tsx`, `+removal.tsx`
- `apps/web/app/[lang]/account/sections/settings/`: `+profile.tsx`, `+contacts.tsx`, `+identity.tsx`, `+passkeys.tsx`, `+sessions.tsx`, `+choices.tsx`, `+nominee.tsx`, `+data.tsx`
- `apps/web/app/[lang]/account/sections/chat/`: `+list.tsx`, `+thread.tsx`, `+composer.tsx`, `+visit-card.tsx`

**Steps**

- Move code only. The page files keep the data loading and put the parts in order.

**Test:** The browser tests, unchanged, with pictures of each page before and after.

**Done:** No visible change.

**Way back:** Take the change back.

#### S1-09 Split the staff console

**Goal:** Each queue has its own file.

**Size** M. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/web/app/[lang]/staff/`: `console.tsx`, `+workspace.tsx`
- `apps/web/app/[lang]/staff/queues/`: `+identity.tsx`, `+authority.tsx`, `+papers.tsx`, `+offers.tsx`, `+matches.tsx`, `+signals.tsx`, `+corrections.tsx`, `+live-video.tsx`, `+visits.tsx`, `+complaints.tsx`, `+approvals.tsx`

**Steps**

- Move code only. workspace.tsx starts empty.

**Test:** The browser tests, unchanged.

**Done:** No visible change.

**Way back:** Take the change back.

#### S1-10 Split the property page

**Goal:** Sellers, costs and facts can change without the page file.

**Size** S. **Waits for** S0-03, S0-04. **Findings** none, preparation.

**Files**

- `apps/web/app/[lang]/property/[id]/`: `page.tsx`, `+seller-row.tsx`, `+costs.tsx`, `+facts.tsx`, `+land.tsx`

**Steps**

- Move code only.

**Test:** The browser tests, unchanged.

**Done:** No visible change.

**Way back:** Take the change back.

#### S1-11 Migration 009, all database changes for stage 2

**Goal:** Stage 2 needs no further migration, so nobody waits for a number or creates the types twice.

**Size** M. **Waits for** S0-02, S0-04. **Findings** PRV-19, PRV-21.

**Files**

- `database/`: `+009_launch_rules.sql`
- `apps/server/src/`: `db-types.ts`
- `database/tests/`: `+009_launch_rules_test.sql`

**Steps**

- Add everything in section 3.4, in one migration that only adds. Old code must run on the new tables.
- Take away PUBLIC from privileged functions. Add PIN code and boundary to the history trigger.
- Create the types again once.

**Test:** One rule test for each new rule, and a run from an empty database and from a copy of 008 with demonstration data.

**Done:** Stage 2 cards name no column that is missing here.

**Way back:** Only additions, so the old program keeps working. A mistake is corrected by a new migration, never by editing 009.

#### S1-12 Shared lists for stages 2 and 3

**Goal:** Error codes, settings, notice texts, rule fields and answer types exist before the tasks that use them.

**Size** M. **Waits for** S0-02. **Findings** LST-36.

**Files**

- `apps/server/src/`: `errors.ts`, `settings.ts`, `templates.ts`, `state-rules.ts`
- `apps/web/lib/`: `types.ts`, `text.ts`, `+field-text.ts`
- `apps/server/test/`: `rules.test.ts`

**Steps**

- Add the codes, settings, notices and types listed in section 3.5, with English and Hindi text each.
- Error texts take their numbers from the rule set. Nothing fixed by law stays in errors.ts.
- field-text.ts holds one text in both languages for each code of a field error.

**Test:** Each code and notice has two languages. An error with a number shows the number of the rule set.

**Done:** Stage 2 and 3 cards name no code, setting or notice that is missing here.

**Way back:** Take the change back before stage 2 starts. After that, only add.

#### S1-13 One gate for every request

**Goal:** Restriction, fresh checks, limits, field errors and file requests are decided in one place.

**Size** M. **Waits for** S0-04, S0-05, S1-11, S1-12. **Findings** SCA-08, SCA-03, OPS-06, MED-06, WEB-01, ADM-06, ACC-05.

**Files**

- `apps/server/src/`: `http.ts`, `app.ts`, `+restriction.ts`, `+limits.ts`
- `apps/server/test/`: `+request-gate.test.ts`

**Steps**

- restriction.ts lists what a restricted account and a suspended account may still do. Every changing route is refused unless it is on the list. A test fails when a new route has no entry.
- Add requireFresh, which accepts a code or passkey used in the last five minutes.
- limits.ts gives each public route a limit by address and by person, with a row for each time window.
- Field errors carry a code and values as well as the English text, so old screens keep working.
- Public files, the health check and figures no longer look up the session. Ready also writes and deletes a small file.

**Test:** Each account state against a list of routes. Limits with two people behind one address. Ready with a full disk (simulated).

**Done:** No module checks the account state by itself.

**Way back:** Take the change back. The new tables may stay.

#### S1-14 Split the tests the same way

**Goal:** Two tasks never need the same test file.

**Size** M. **Waits for** S0-04. **Findings** none, preparation.

**Files**

- `apps/server/test/`: `offers.test.ts`, `conversations.test.ts`, `identity.test.ts`, `clock.test.ts`, `staff-tools.test.ts`, `trust.test.ts`, `media.test.ts`, `papers.test.ts`, `readiness.test.ts`, `search.test.ts`, `market.test.ts`, `+commerce.test.ts`, `+properties.test.ts`
- `apps/web/e2e/`: `journey.spec.ts`, `screens.spec.ts`, `+listing.spec.ts`, `+contact.spec.ts`, `+offer.spec.ts`, `+staff.spec.ts`, `+account.spec.ts`, `+public.spec.ts`
- `apps/server/test/offers/`: `+create.test.ts`, `+lifecycle.test.ts`, `+authority.test.ts`, `+publishing.test.ts`
- `apps/server/test/conversations/`: `+chats.test.ts`, `+calls.test.ts`, `+visits.test.ts`
- `apps/server/test/identity/`: `+sign-in.test.ts`, `+account.test.ts`, `+notices.test.ts`
- `apps/server/test/clock/`: `+jobs.test.ts`, `+notices.test.ts`, `+retention.test.ts`
- `apps/server/test/staff/`: `+access.test.ts`, `+accounts.test.ts`, `+queues.test.ts`, `+corrections.test.ts`, `+state-rules.test.ts`, `+matches.test.ts`
- `apps/server/test/trust/`: `+complaints.test.ts`
- `apps/server/test/media/`: `+reading.test.ts`, `+uploads.test.ts`
- `apps/server/test/search/`: `+results.test.ts`, `+saved.test.ts`

**Steps**

- Move tests only. The names of the tests stay the same, so the result lists can be compared.

**Test:** Same number of tests, same names, all green.

**Done:** Each part of the code has its own test file.

**Way back:** Take the change back.

### Stage 2: Server repairs

#### S2-01 First administrator, roles and recovery

**Goal:** An empty production system can grow a team, and a person who leaves loses access.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** ADM-01, ADM-02, ADM-03, ACC-05, ACC-09.

**Files**

- `apps/server/src/`: `manage.ts`
- `apps/server/src/modules/staff/`: `roles.ts`, `approvals.ts`
- `apps/server/src/modules/`: `passkeys.ts`
- `apps/server/test/`: `manage.test.ts`
- `apps/server/test/staff/`: `+roles.test.ts`

**Steps**

- The server command appoints administrators until two are active, then refuses. It writes to the audit log.
- Add a route to take a role away. It needs a second person for administrators, ends the sessions at once, and refuses to go below two administrators.
- Staff must hold two passkeys. A reset needs two administrators, or the server command with both names in the audit log.
- Adding or removing a passkey asks for a fresh check. A passkey registered twice gives a clear answer, and open challenges are limited to five for each account.

**Test:** From an empty database: migrate, prepare, two administrators, one reviewer, one role taken away, one lost passkey. Real switches on.

**Done:** The path that stopped in S0-01 now runs to the end.

**Way back:** The new routes can be taken back. Roles already given stay valid.

#### S2-02 Restriction, bans and the road back

**Goal:** Restrict means something, a ban can be appealed, and nobody undoes a ban alone.

**Size** M. **Waits for** S2-01, S2-09, S2-19. **Findings** ADM-06, ADM-07, ADM-14, TRU-03.

**Files**

- `apps/server/src/modules/staff/`: `accounts.ts`, `approvals.ts`
- `apps/server/src/modules/trust/`: `appeals.ts`
- `apps/server/src/`: `restriction.ts`
- `apps/server/test/staff/`: `accounts.test.ts`
- `apps/server/test/trust/`: `+appeals.test.ts`

**Steps**

- Apply D-01: a restricted account may read, answer in existing chats, appeal, download and delete. Its live offers pause.
- Restrict automatically after repeated confirmed warnings about payments, with a notice, a reason and a review within 48 hours by a person.
- Lifting a ban, or changing a ban to a restriction, needs a second person. Write account.suspend and one offer.remove for each offer, and tell the person.
- Accept appeals from the appeal-only session of S2-19, for the account and for each removed offer. When an offer comes back but another live offer exists, answer OFFER_EXISTS instead of error 500.

**Test:** The full table of account state against action. Ban, appeal, a different reviewer, restore.

**Done:** Each row of section 3.6 has a test.

**Way back:** Set the automatic rule to off in settings. States already set stay visible to staff.

#### S2-03 Private chats and papers only with a case

**Goal:** Staff can open private things only when a real case names them.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** ADM-04, ADM-05, ADM-13.

**Files**

- `apps/server/src/modules/staff/`: `access.ts`
- `apps/server/test/staff/`: `access.test.ts`

**Steps**

- A chat opens only with a complaint whose subject is that chat or one of its messages, or with a legal order for it. A paper opens only with a waiting check, a complaint or an order that names it.
- The person who filed the complaint can never open it as staff. The rule is also in the database (009).
- Access ends after 30 minutes and can be renewed with a reason. More than 20 openings in an hour writes a security event and tells the administrators.

**Test:** A complaint about another chat, one's own complaint, a decided check, an ended access, an order.

**Done:** The route accepts no number typed by hand without a matching subject.

**Way back:** Take the route change back. The database rule stays, and a mistake in it is corrected by a new migration.

#### S2-04 Decisions on papers and identity

**Goal:** A decision says exactly what was seen, how long it holds, and can be cancelled.

**Size** M. **Waits for** S2-09. **Findings** ADM-10, ADM-11, ADM-20, LST-10.

**Files**

- `apps/server/src/modules/staff/`: `verifications.ts`, `authority.ts`, `papers.ts`
- `apps/server/test/staff/`: `+decisions.test.ts`

**Steps**

- The decision carries the document id. If the waiting row has another file by now, answer PAPER_CHANGED.
- Every pass has an end date: identity two years, RERA until the registration ends, business one year, all from settings. The reviewer can shorten it.
- Add revoke for a passed check, with a reason and a notice. It evaluates every offer of the person again.
- For a yes from an owner, show whether that owner's own title has passed. Refuse to pass it before that.

**Test:** A file swapped between opening and deciding. A revoked identity with two live offers.

**Done:** No check without an end date can be passed.

**Way back:** Take the change back. End dates already set stay.

#### S2-05 Staff workspace for one property

**Goal:** From any report, staff reach the property and can act on each part of it.

**Size** L. **Waits for** S2-09, S2-31. **Findings** ADM-08, ADM-09.

**Files**

- `apps/server/src/modules/staff/`: `workspace.ts`
- `apps/server/test/staff/`: `+workspace.test.ts`

**Steps**

- One answer with the property, all offers in every state, files, checks, reports, corrections, history and audit rows.
- Actions: hide or remove one file, hide one review, pause or remove an offer, freeze or release the property. Each needs a reason code, tells the owner and can be appealed.
- Use take-down.ts from S2-31 for files, so the file, its small copies and the edge copy go together.

**Test:** Each action by each role, and the public page after each action.

**Done:** Every queue item can be solved without knowing an id.

**Way back:** Take the change back. Files hidden can be shown again for 30 days.

#### S2-06 Queues, claims and the audit log

**Goal:** Two people never work on one case, and queues have no hidden end.

**Size** M. **Waits for** S2-31. **Findings** ADM-12, ADM-13, MED-11.

**Files**

- `apps/server/src/modules/staff/`: `queues.ts`, `shared.ts`, `audit.ts`
- `apps/server/src/modules/`: `duties.ts`
- `apps/server/test/staff/`: `queues.test.ts`
- `apps/server/test/`: `duties.test.ts`

**Steps**

- Pages with a cursor, oldest deadline first. One query counts all queues.
- Claim a case for 20 minutes, with renewal, release and take-over by an administrator.
- Each staff read of private data writes an audit row: payments, incidents, orders, people. The search for people is only for the roles in section 3.6.
- Orders move files through take-down.ts after the order is saved.

**Test:** Two people claim at once. More than 50 waiting cases. An order whose save fails.

**Done:** The number beside a queue is equal to the rows it holds.

**Way back:** Take the change back. Claims end by themselves.

#### S2-07 Corrections and staff visits

**Goal:** An approved correction is as safe as a new listing, and a staff visit proves what it says.

**Size** M. **Waits for** S2-09, S2-12. **Findings** LST-14, LST-34.

**Files**

- `apps/server/src/modules/staff/`: `corrections.ts`, `visits.ts`
- `apps/server/test/staff/`: `corrections.test.ts`, `+site-visits.test.ts`

**Steps**

- Check a correction with the same function as a new listing, build the identity keys again, evaluate every offer, and tell all sellers.
- A changed pin or area ends the decision that was based on the old one.
- A visit needs the phone's own position with its accuracy, at least two photos taken there, and a distance of 50 m for buildings and 200 m for land. A typed position needs a second person.
- Keep the photo's own time and place privately as proof.
- A visit ends as passed or refused, with a reason. For land a pass counts for twelve months, and the seller is told 30 days before the end.

**Test:** A correction with a crossed boundary, with a pin in another district, and with two live offers. A visit that is refused, and one that has ended.

**Done:** No route changes a public fact without the checks of a new listing.

**Way back:** Take the change back. Old values are in the property history.

#### S2-08 Places and opening a state

**Goal:** Staff can add places and open a state without a code release.

**Size** L. **Waits for** S2-09, S2-12. **Findings** ADM-15, ADM-19, SRC-02, SRC-13, SRC-16, TRU-08, LST-33, EXT-04, SRC-11.

**Files**

- `apps/server/src/modules/staff/`: `places.ts`, `state-rules.ts`
- `apps/server/src/modules/`: `places.ts`
- `apps/server/src/`: `seed.ts`
- `apps/server/test/staff/`: `state-rules.test.ts`
- `apps/server/test/`: `+places.test.ts`

**Steps**

- Import states, districts, cities, localities and landmarks from a file: first a test run with a list of differences, then a second person approves.
- Cities and districts are places that contain localities, so Raipur finds the city. Exact names come first, then the start of a name, then sound.
- Rule sets are saved from named fields. Opening or closing a state needs a second person. Closing pauses the live offers there, opening evaluates them again and tells everybody who asked to be told.
- The place list needs two letters, returns ten rows and has its own limit.
- A tool replaces provisional village codes with official ones and builds the keys again, with a report of clashes.

**Test:** Raipur, Nava Raipur and Naya Raipur in both languages and with mistakes. Import of 20,000 places. Close and open a state.

**Done:** A second state can be prepared on the staging server by an administrator alone with an approver.

**Way back:** Each import has a number and can be taken back as long as no property uses its places.

#### S2-09 The rules that make an offer live

**Goal:** One function decides, from the present facts, whether an offer may be public.

**Size** L. **Waits for** S2-11. **Findings** LST-03, LST-04, LST-12, LST-13, LST-16, LST-18, LST-33, LST-02, LST-01, LST-09, LST-10, LST-20.

**Files**

- `apps/server/src/`: `publishing.ts`, `demo.ts`
- `apps/server/test/`: `make.ts`
- `apps/server/test/offers/`: `publishing.test.ts`

**Steps**

- Give each check a fingerprint of the facts it used. A staff decision counts only while the fingerprint is the same.
- A rival claim freezes the property only after its papers have passed. Before that it is a note for staff. Lock the property while deciding, so two claims at once are both seen.
- Each compulsory proof must be valid by itself. A project needs the business check and the project registration.
- Compare khasra texts in their normal form and hold the whole group of small plots for review.
- One unedited photo is needed. If only edited ones exist, say so in the reason.
- A dispute decided against a seller removes the offer with an appeal. A closed state pauses its offers.
- Bring the demonstration data and make.ts in line with the new rules.
- An offer without a complete price can never reach the last step. Return PRICE_NEEDED before the database refuses.
- The rule for land asks for the live checks that the rule set of the state names. At first both are needed: a passed video check and a passed staff visit, each still valid. All public texts of the offer and its files go through the check of S2-11. The proof must fit the role by the table in section 3.6.

**Test:** One test for each rule. Two rival claims at the same moment. Photos deleted after approval. Fifty random orders of the same events must end in the same state.

**Done:** The database rule for live offers is never the first to complain.

**Way back:** Keep the old fingerprint-free reading behind a setting for one release. Run a dry count of the offers that would change before turning it on.

#### S2-10 Editing, closing and selling

**Goal:** No edit breaks a live offer, and a sale is confirmed by the owner.

**Size** M. **Waits for** S2-09, S2-12. **Findings** LST-02, LST-11, LST-24, LST-29.

**Files**

- `apps/server/src/modules/offers/`: `lifecycle.ts`, `shared.ts`
- `apps/server/test/offers/`: `lifecycle.test.ts`

**Steps**

- After draft, a price or a compulsory term can be changed but not cleared. Each edit needs If-Match, otherwise VERSION_NEEDED.
- The only seller of an unpublished property may change address, pin, area and boundary, with the checks of a new listing.
- When a broker reports a sale, the owner who agreed is asked. Yes, or no answer in seven days, closes the others. No opens a case.
- Add a preview answer with the page as a buyer will see it.

**Test:** Clear the price in each state. Two tabs. A sale denied by the owner.

**Done:** No order of edits gives error 500.

**Way back:** Take the change back.

#### S2-11 Words that must not be published

**Goal:** The rule against unfair preferences works in the words people really use.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** LST-19, LST-20, PRV-17.

**Files**

- `apps/server/src/`: `words.ts`, `+word-lists.ts`
- `apps/server/test/`: `+words.test.ts`

**Steps**

- Lists for caste, religion, region, food and marital status, in English, Hindi and mixed spelling, with a reason code for each group.
- One function checks all public text: descriptions, names, labels, building names, reviews and replies. It finds phone numbers written as words or with signs between digits.
- Keep a held-out list of 200 real sentences, half of them harmless, and record the share that is found and the share that is wrong.

**Test:** The held-out list. A person not involved in the word lists writes it.

**Done:** At least 95 of 100 bad sentences go to review and at most 3 of 100 harmless ones.

**Way back:** Each group has its own switch.

#### S2-12 Matching places and properties

**Goal:** The same property is found, different ones stay apart, and nothing private leaks on the way.

**Size** L. **Waits for** S2-09. **Findings** LST-07, LST-09, LST-15, LST-26, LST-28, PRV-09, PRV-10, SCA-06, SRC-02, WEB-01, WEB-09, PRV-08.

**Files**

- `apps/server/src/`: `matching.ts`, `names.ts`, `geo.ts`
- `apps/server/src/modules/offers/`: `create.ts`
- `apps/server/test/`: `make.ts`, `+matching.test.ts`, `+geo.test.ts`
- `apps/server/test/offers/`: `create.test.ts`

**Steps**

- A missing tower or plot number means unknown and leads to a review, not to a second property.
- A match with a property that is not public answers only that a likely match exists. No address, pin or id.
- Separate fields for flat number and address. Refuse an address that contains the flat number, and check the PIN code and district against the locality.
- Keep the facts each seller sent. Public facts come from the first seller whose right was proved. Differences go to a reviewer.
- Boundary is compulsory for land when the rule set says so. Refuse repeated corners and overlapping edges.
- Lock the identity key and a small map square instead of the whole locality. A project needs a name.
- Field errors carry codes from field-text.ts.
- A listing is accepted only with the seller's yes to a public exact place. The yes is saved with the date and the version of the text.

**Test:** Twenty people with one khasra, with and without plot number. Fifty listings at once in one locality. The answer for a draft match holds no private field.

**Done:** The comparison table of the documents is a table of tests.

**Way back:** Take the change back. The facts of each seller stay stored.

#### S2-13 Proof of the right to sell

**Goal:** The paper fits the role, and a request for permission is polite and short-lived.

**Size** M. **Waits for** S2-09, S2-15. **Findings** LST-10, LST-25, LST-30, LST-31, LST-37, NOT-01.

**Files**

- `apps/server/src/modules/offers/`: `authority.ts`, `papers.ts`
- `apps/server/src/`: `rotate.ts`
- `apps/server/test/offers/`: `authority.test.ts`

**Steps**

- A table of allowed papers for each role. An owner sends a title, a broker the owner's yes, a holder of a power of attorney that paper.
- Ask for the registration number with the format of its state.
- One request for each owner and property, three a day for each receiving number, sent through the queue, with the broker's name and the locality.
- Requests end after 30 days, so an old hash key can be removed. A co-owner withdraws only their own permission.
- Tell the broker that the owner was asked only after the message was taken by the supplier.

**Test:** Each role with each paper. The fourth request to one number.

**Done:** Changing the hash key leaves no row that needs the old one after 30 days.

**Way back:** Take the change back.

#### S2-14 Merging and separating

**Goal:** A merge and its undo leave every case, bookmark and page right.

**Size** M. **Waits for** S2-09, S2-12. **Findings** LST-17.

**Files**

- `apps/server/src/`: `merging.ts`
- `apps/server/src/modules/staff/`: `matches.ts`
- `apps/server/test/staff/`: `matches.test.ts`

**Steps**

- Move waiting matches, saved rows, comparisons, corrections and reports to the property that stays, and drop doubles.
- Undo restores the frozen state, evaluates both properties and announces both.
- Answer with a temporary address change instead of a permanent one.

**Test:** Merge, act, separate, and compare every table that holds a property id. The list of such tables comes from the database, so a new table fails the test.

**Done:** No row points to a property that is not there.

**Way back:** Separate is the undo.

#### S2-15 Messages that really go out

**Goal:** No message is marked as sent unless a supplier took it.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** NOT-01, NOT-02, NOT-08, NOT-09, NOT-12, ACC-01, CHT-12.

**Files**

- `apps/server/src/`: `sms.ts`, `senders.ts`, `notify.ts`, `env.ts`
- `apps/server/test/`: `senders.test.ts`
- `deploy/`: `site.env.example`

**Steps**

- List the SMS that the code can send, with their languages. Production does not start while one has no registered template, unless that kind is moved to email by a setting.
- The sender answers sent, no address, not set up or failed. Only sent counts as sent.
- By default the first message of an enquiry, the question about availability, visits and the pause go by SMS or email, whichever the person has.
- A sign-in notice goes only for a new device, by email first.
- Offer browser notices only when both keys exist.
- List every template name in the example settings.

**Test:** Each kind, for a person with only a phone, only an email, or both. A missing template. A supplier that answers late.

**Done:** Set off to on with no template, the program lists the missing names and stops.

**Way back:** The channel for each kind is a setting.

#### S2-16 The work queue

**Goal:** A slow supplier or a late clock delays one job only, and nothing is lost in silence.

**Size** L. **Waits for** S2-15. **Findings** NOT-03, NOT-04, NOT-06, MED-05, CHT-12.

**Files**

- `apps/server/src/`: `clock.ts`, `worker.ts`, `jobs.ts`, `db.ts`
- `apps/server/src/clock/`: `notices.ts`
- `apps/server/test/clock/`: `+schedule.test.ts`, `notices.test.ts`
- `apps/server/test/`: `crash.test.ts`

**Steps**

- Each scheduled job has its own times, its last run saved, a time limit and one running copy.
- Sending: claim a group in a short transaction, send outside of it, save each result. Ten at once for each channel. Try again after 1, 4, 16 and 64 minutes, then mark as given up and count it.
- SMS and email wait during quiet hours, except security, legal and the visit in the next two hours.
- Queues with their own size: photos, videos, text reading, papers. Long jobs renew their time instead of starting twice.
- A longer time limit for deletion work only.
- Raise an alarm when a job is late by more than twice its interval.

**Test:** Stop the worker in each step and count messages. A supplier that needs 20 seconds. A worker that was off for three days.

**Done:** The crash test sends every message once, or names the one that is uncertain.

**Way back:** The old single tick stays behind a setting for one release.

#### S2-17 Reminders, alerts, prices and signals

**Goal:** Each scheduled job covers everything it should, also after a pause.

**Size** M. **Waits for** S2-16. **Findings** NOT-05, SRC-09, SRC-10, SRC-11, SRC-17, TRU-04, TRU-05, CHT-03, PRV-06.

**Files**

- `apps/server/src/clock/`: `availability.ts`, `alerts.ts`, `signals.ts`, `prices.ts`, `trust-report.ts`, `calls.ts`
- `apps/server/src/modules/commerce/`: `trust-report.ts`
- `apps/server/src/modules/`: `insights.ts`
- `apps/server/src/modules/search/`: `searches.ts`
- `apps/server/test/clock/`: `jobs.test.ts`
- `apps/server/test/`: `insights.test.ts`

**Steps**

- Pause an offer only when a reminder was sent at least 48 hours before.
- Alerts follow offers by time of publication from a saved marker, also new sellers on known properties. No saved consent means no alert. Those waiting longest come first.
- Leave disputed properties out of prices, compute the affected months again, and use one minimum of records everywhere.
- Signals leave out what is already known before the limit.
- The trust report counts appeals, removals and bans on their own and shows the three missing figures.
- End calls without a sign of life after 45 seconds.

**Test:** More than 20 new results. A second seller. A worker off for three days. 500 known signals and one new.

**Done:** Each job has a test with a pause.

**Way back:** Each job has its own switch.

#### S2-18 Keeping and deleting data

**Goal:** Every table has a period, and the period is kept.

**Size** L. **Waits for** S2-16, S2-31. **Findings** PRV-03, PRV-14, PRV-18, NOT-06, LST-31, PRV-02.

**Files**

- `apps/server/src/clock/`: `retention.ts`, `deletions.ts`, `files.ts`, `checks.ts`
- `apps/server/src/`: `+retention.ts`
- `apps/server/test/clock/`: `retention.test.ts`
- `apps/server/test/`: `backup.test.ts`

**Steps**

- retention.ts lists every table with its period, what starts it, and what holds it (complaint, legal order, dispute). The periods are in section 3.7.
- A test reads the tables from the database and fails if one is missing in the list.
- Delete in groups of 500 with a budget of five minutes for each run. Each run saves its count.
- Remove files not attached or not finished after seven days, also the raw copy.
- Write each account deletion to the list outside the database once, from a saved marker, so a restore deletes it again.

**Test:** One row at the edge of each period, once held and once not. 100,000 old rows.

**Done:** A dry run on staging prints what would be deleted, table by table.

**Way back:** Start with the dry run. Deleting is turned on by a setting, one table at a time.

#### S2-19 Sign-in and sessions

**Goal:** Nobody can lock another person out, and important changes need proof of presence.

**Size** L. **Waits for** S2-15. **Findings** ACC-03, ACC-04, ACC-05, ACC-11, ACC-12, ACC-13, PRV-07, TRU-03, NOT-09, NOT-12.

**Files**

- `apps/server/src/modules/identity/`: `sign-in.ts`, `sessions.ts`, `shared.ts`
- `apps/server/test/identity/`: `sign-in.test.ts`

**Steps**

- Count code requests by number and requester together. Beyond that ask for a small proof of work, not for a refusal. A total for the day stops the spending on SMS and tells the person on call.
- Raise the limit for one address to fit shared mobile networks, and set a tighter one for new numbers from it.
- Add the fresh check route, and a session that opens only the appeal for a banned person.
- When the privacy notice has a new version, ask again after sign-in and record version and language.
- Clear the cookie with its full attributes. A sixth attempt at once gets the normal refusal. The development inbox needs its switch.
- The sign-in code goes out in the language of the page, each with its registered template.

**Test:** One attacker against one number while the owner signs in. 200 people behind one address. A banned person.

**Done:** The real owner can always sign in during an attack on the number.

**Way back:** Limits are settings. The rest can be taken back.

#### S2-20 Contacts and profile

**Goal:** An account survives a lost phone.

**Size** M. **Waits for** S2-11, S2-19. **Findings** ACC-02, ACC-07, ACC-10, LST-20, LST-05.

**Files**

- `apps/server/src/modules/identity/`: `contacts.ts`, `profile.ts`, `nominee.ts`
- `apps/server/test/identity/`: `+contacts.test.ts`

**Steps**

- One confirmed phone and one confirmed email for each account. Adding or changing needs a fresh check and a code to the new contact.
- Tell the old contact, and let it stop the change for 72 hours.
- If a contact belongs to another account, say it only after the code was right. Then offer to close the empty one.
- The language of notices is its own choice. An empty change is refused. Names pass the check of S2-11.
- The answer for one's own account says for each check: waiting, passed until a date, ends soon, ended.

**Test:** Change by a thief with an open session. A number that was given to a new person by the phone company.

**Done:** Sign-in works with either contact.

**Way back:** Take the change back. Second contacts stay stored and unused.

#### S2-21 Download, correction, consent and deletion

**Goal:** The four data rights work from request to result.

**Size** L. **Waits for** S2-18, S2-19, S2-22. **Findings** ACC-06, PRV-02, PRV-04, PRV-05, PRV-06, PRV-07.

**Files**

- `apps/server/src/modules/identity/`: `deletion.ts`, `export.ts`, `consents.ts`
- `apps/server/src/modules/staff/`: `data-requests.ts`
- `apps/server/test/identity/`: `+data-rights.test.ts`

**Steps**

- Deleting needs a fresh check, hides everything at once, and can be cancelled for seven days by signing in.
- After that remove descriptions, names, files and public pages without another approved seller. Keep only what retention.ts lists.
- The download is a file made in the background, with all messages of the person's chats, replies, papers, checks and requests. It names what was left out and why.
- A correction names the field and the right value. Staff apply it or refuse with a reason, and cannot close it otherwise.
- Consent has three answers: yes, no, not asked. Not asked means no.

**Test:** Delete, then ask every public address and every file address. An account with 30,000 messages. A new table fails the test until it is in the download or in the list of reasons.

**Done:** Each right is followed from the button to the result in one browser test.

**Way back:** The seven days are the undo for people. The code can be taken back.

#### S2-22 What the public may see

**Goal:** One function decides whether a property is visible and which details it shows.

**Size** M. **Waits for** S2-09. **Findings** PRV-02, PRV-08, PRV-10, PRV-11, LST-21, ADM-16, SCA-05.

**Files**

- `apps/server/src/modules/`: `properties.ts`
- `apps/server/src/`: `+visibility.ts`
- `apps/server/src/modules/search/`: `saved.ts`, `comparison.ts`
- `apps/server/test/`: `properties.test.ts`
- `apps/server/test/search/`: `saved.test.ts`

**Steps**

- visibility.ts answers: hidden, closed page or public. All property routes, saved lists and comparisons use it.
- A property without an approved offer shows a page without address, pin, photos and description, for 90 days, then not found.
- Apply D-02: the exact pin is public for every kind of property, as long as an approved offer is there and the seller's yes is stored. The flat number and the door number never are.
- Pins of many properties cannot be collected quickly: the map answer has at most 200 points, and the limits of S1-13 count for pins too.
- Saving or comparing a property that is not public is refused. Badges show only checks for this role and property.
- Count one view for each visitor and day, without robots and without the seller, collected in memory and written every ten seconds.

**Test:** Each route with a draft, a removed, a merged and a frozen property. An offer without the seller's yes shows no pin.

**Done:** A search over all routes finds no property route without visibility.ts.

**Way back:** A setting shows only the locality instead of the pin.

#### S2-23 Notices, blocks and browser notices

**Goal:** Notices are counted right and security messages always arrive.

**Size** S. **Waits for** S2-15. **Findings** ACC-08, NOT-07, NOT-10, NOT-11, CHT-11.

**Files**

- `apps/server/src/modules/identity/`: `notices.ts`, `blocks.ts`
- `apps/server/src/modules/commerce/`: `push.ts`
- `apps/server/test/identity/`: `notices.test.ts`, `+blocks.test.ts`

**Steps**

- A real count of unread notices. Mark one or all as read.
- At least one of SMS and email stays on for security.
- An unknown account to block gives NOT_FOUND. A block writes an event that the calls of S2-24 listen to.
- Ten browsers for each account. The oldest goes first.

**Test:** More than 50 unread. Turn off every channel. The eleventh browser.

**Done:** The number in the header and on the page are the same.

**Way back:** Take the change back.

#### S2-24 Calls and live connections

**Goal:** Each step of a call checks permission, and a connection costs us something only when it is useful.

**Size** L. **Waits for** S2-23. **Findings** CHT-01, CHT-03, CHT-08, CHT-09, CHT-10, SCA-04, ADM-06, CHT-12.

**Files**

- `apps/server/src/modules/conversations/`: `calls.ts`, `recording.ts`
- `apps/server/src/modules/`: `live-socket.ts`
- `apps/server/src/`: `live.ts`
- `apps/server/test/conversations/`: `calls.test.ts`
- `apps/server/test/`: `+live-socket.test.ts`

**Steps**

- Apply D-03: the seller needs a passed identity check, the buyer a confirmed phone, and more only if the seller asks for it.
- Check block, permission, account state and offer on answer and on each signal. A block or a withdrawal ends the call on both sides.
- States: ringing, answered, declined, missed, cancelled, ended, failed. A sign of life every 15 seconds.
- Keep signals on the server for 30 seconds until the other side is ready.
- Relay passwords only for a member of a running call, for ten minutes, with a limit.
- Limits for connections by address and account, no connection without a session after five seconds, and session checks in groups of 1,000.
- A call belongs to a chat or to a land video check, which S2-27 needs.
- A restricted account can finish a running call and start none. The text about quiet hours explains the exception when both sides agreed.

**Test:** Block during ringing, during the call and between two signals. The page closes. 70,000 sessions in the check (simulated).

**Done:** No call stays open for more than one minute after both sides are gone.

**Way back:** Take the change back. The switch for calls turns them off without a release.

#### S2-25 Visits, reviews and seller pages

**Goal:** A review needs a visit that both sides know of.

**Size** M. **Waits for** S2-11, S2-23. **Findings** CHT-04, CHT-05, CHT-06, TRU-09, LST-20, LST-21, ADM-09.

**Files**

- `apps/server/src/modules/conversations/`: `visits.ts`, `reviews.ts`, `sellers.ts`
- `apps/server/test/conversations/`: `visits.test.ts`

**Steps**

- One open proposal for each chat, ten a day for each person, one notice for each group of changes.
- After the start nothing can be moved. Each side says whether it took place. Same answer, or no objection for 72 hours, completes it. Different answers go to staff.
- Reviews pass the word check, can be reported and hidden, and the reply too.
- The seller page shows the role beside each offer and only the badges that belong to it.

**Test:** Each pair of answers. A change one minute after the start. A hidden review in the average.

**Done:** One person alone can never create a review.

**Way back:** Take the change back.

#### S2-26 Chats, messages and lists

**Goal:** Lists are complete, fast and in the right order.

**Size** M. **Waits for** S2-23. **Findings** CHT-07, CHT-14, CHT-15, SCA-07.

**Files**

- `apps/server/src/modules/conversations/`: `chats.ts`, `messages.ts`, `shared.ts`
- `apps/server/src/modules/offers/`: `list.ts`
- `apps/server/test/conversations/`: `chats.test.ts`

**Steps**

- Pages, a filter by property and state, and a search by name in both lists.
- Order by the last message number saved on the chat.
- Show the door number from the confirmed visit until 30 days after a completed one.
- Close a chat when its offer has ended and 90 days passed without a message. A closed chat can be read.

**Test:** 500 chats and 300 offers. The query plan uses the index.

**Done:** No list ends without a way to the next page.

**Way back:** Take the change back.

#### S2-27 Live checks for land

**Goal:** Land can go live after a video call and a staff visit, and both leave proof.

**Size** L. **Waits for** S2-09, S2-24. **Findings** LST-01.

**Files**

- `apps/server/src/modules/offers/`: `appointments.ts`
- `apps/server/src/modules/staff/`: `live-video.ts`
- `apps/server/test/offers/`: `+live-video.test.ts`

**Steps**

- For the video call and for the staff visit the seller offers times, a reviewer accepts one, and both get a reminder. Moving and cancelling follow the rules of a visit.
- The video call comes first. The visit can be booked only after it has passed, so nobody travels for a listing that fails at once.
- The video check is a call on our own call code. The reviewer opens it from the case, the seller from the notice.
- During the call the reviewer records position, corners seen, papers shown and the answers. No video is kept, in line with the privacy notice.
- A pass ends after twelve months. The seller is told 30 days before. The rule set of the state decides whether land needs the call, the visit, either or both.

**Test:** The whole road from a draft plot to a live offer, with two browsers and a recorded visit. A missed call. An ended pass. Each of the four values of the rule set.

**Done:** A plot in the test state becomes public without any step outside the product.

**Way back:** The rule set can ask for only one of the two.

#### S2-28 Complaints

**Goal:** Each complaint is confirmed, followed and answered in time.

**Size** M. **Waits for** S2-02, S2-15. **Findings** TRU-01, TRU-02, TRU-06, ADM-09.

**Files**

- `apps/server/src/modules/trust/`: `complaints.ts`, `shared.ts`
- `apps/server/src/clock/`: `complaints.ts`
- `apps/server/test/trust/`: `complaints.test.ts`

**Steps**

- Confirm at once with number, copy and deadline, by SMS or email.
- The reporter can add text and files until the decision. The page shows the desk in charge and the name of the officer.
- Reports about a message need sign-in, because only members of the chat can prove it.
- Group reports about one subject. Limit by person, address and subject. The two-hour kinds page the duty person, and a wrong urgent mark is lowered by staff with a reason.
- A review and a seller's reply can be reported like any other subject.

**Test:** 200 urgent reports about one property. An added file. A visitor and a message.

**Done:** No complaint waits 48 hours without an answer to the reporter.

**Way back:** Take the change back.

#### S2-29 Requests to lawyers and surveyors

**Goal:** A request reaches a real person or cannot be sent.

**Size** S. **Waits for** S2-15. **Findings** TRU-07.

**Files**

- `apps/server/src/modules/commerce/`: `professionals.ts`
- `apps/server/test/commerce/`: `+professionals.test.ts`

**Steps**

- A partner has a contact, states, languages and an end date for the licence.
- The request goes to the partner with the buyer's consent and only the needed facts. The partner answers by a signed link. No answer in two days is told to the buyer.
- Without an active partner in the state, the list says so and the button is not there.

**Test:** A state without partners. An ended licence. An answer after the link ended.

**Done:** The page is not fixed to one state.

**Way back:** The feature switch.

#### S2-30 Reading files safely

**Goal:** Good files pass, bad files stop with a reason, identity numbers are not kept.

**Size** L. **Waits for** nothing beyond the opening of the stage. **Findings** MED-01, MED-02, MED-04, MED-08, MED-12, MED-14, PRV-01, LST-32, LST-35.

**Files**

- `apps/server/src/`: `processing.ts`, `read-text.ts`, `media-formats.ts`, `malware.ts`, `+pdf.ts`, `+identity-number.ts`
- `apps/server/test/media/`: `reading.test.ts`
- `apps/server/test/`: `+pdf.test.ts`, `malware.test.ts`

**Steps**

- pdf.ts reads the structure in a separate process with limits on time and memory. It refuses programs, start actions and files inside, also in compressed parts.
- Apply D-06: a masked Aadhaar card, with only the last four digits visible, is accepted. Find twelve digits with the right checksum on any card or paper. Then refuse the file, delete it at once, and ask for a masked copy or another card.
- Cover the QR code of an Aadhaar card in the stored copy, because an old code can hold the full number. If the reader is not sure, a reviewer looks first and can delete the file with one button.
- A picture that cannot be read is refused with a reason and not tried again. Large phone pictures are made smaller while reading.
- Blank unknown tracks of a video instead of refusing the file.
- Read text in English and Hindi. Look for editing marks and set the label ourselves.
- Compute the mark of a file over all its bytes. Compare a photo first by a short index key, and show copies on the same property too.
- A file changes state only from being checked.

**Test:** 200 good PDFs of 1 to 20 MB without a false refusal. The same bad action, plain and compressed. An Aadhaar card with a test number: full, masked, turned on its side, blurred, and with an old QR code. Real iPhone files. A cut-off picture.

**Done:** No file is tried more than five times, and each refusal has a text.

**Way back:** The old PDF check stays behind a setting for one release.

#### S2-31 Uploading, keeping and taking down files

**Goal:** One account cannot fill the disk, a disk fault is seen, and a removed file is really gone.

**Size** L. **Waits for** nothing beyond the opening of the stage. **Findings** MED-03, MED-09, MED-10, MED-13, PRV-15, ADM-10, PRV-01, LST-25, LST-35.

**Files**

- `apps/server/src/modules/`: `media.ts`
- `apps/server/src/`: `files.ts`, `+take-down.ts`
- `apps/server/test/media/`: `uploads.test.ts`
- `apps/server/test/`: `+take-down.test.ts`

**Steps**

- 3 GB for each account and 1 GB a day at first, more after a passed identity check. Videos up to 300 MB. Stop new uploads when less than 15% of the disk is free, and tell the person on call.
- Count the bytes that were written. Answer 503 for a disk fault, so the browser waits instead of trying at once.
- take-down.ts hides a file, its small copies and the edge copy, saves why, and can bring it back for 30 days.
- Save the order of photos as one list. Replacing a paper that is being reviewed makes a new row.
- Papers go out as a stream. Reviewers get pictures of the pages.
- Public files: one day in the browser, one year at the edge with removal by address.
- An upload for a registration carries its number. A mark for editing that we set cannot be removed by the seller. The answer for an identity upload says that an Aadhaar card must be masked.

**Test:** A full disk (simulated). A dropped connection at each step. A removed file is asked for by its old address.

**Done:** The sum of stored bytes for each account is right after upload, refusal and removal.

**Way back:** Limits are settings. Hidden files can be shown again.

#### S2-32 Looking at pictures before they are public

**Goal:** A shocking or naked picture does not reach a public page.

**Size** L. **Waits for** S2-16, S2-30, S2-31. **Findings** MED-07, MED-05.

**Files**

- `apps/server/src/`: `+screening.ts`, `processing.ts`, `read-text.ts`
- `apps/server/src/modules/`: `media.ts`
- `apps/server/test/media/`: `+screening.test.ts`

**Steps**

- A local model gives each picture a value. Clear ones pass, doubtful ones wait for a person, clear bad ones are refused.
- The first ten pictures of a new account and every new file on a live offer wait until the check has run.
- Hosted tours are opened only from the known list, and each new address is seen by staff.
- Text reading runs in its own queue after the picture is ready, and hides it again when it finds a phone number.
- For videos look at one frame every five seconds.

**Test:** A set of harmless house pictures, with at most 2 of 100 held. A small set of marked test pictures. The model is not there: files wait, they do not pass.

**Done:** No path makes a file public without a saved result.

**Way back:** A setting sends every new file to a person instead.

#### S2-33 Search answers that are right

**Goal:** The order, the counts and the prices say what they claim.

**Size** M. **Waits for** S2-22. **Findings** SRC-04, SRC-05, SRC-06, SRC-07, SRC-08, SRC-12, SRC-15.

**Files**

- `apps/server/src/modules/search/`: `filters.ts`, `query.ts`, `routes.ts`
- `apps/server/src/modules/`: `market.ts`
- `apps/server/test/search/`: `results.test.ts`, `+order.test.ts`
- `apps/server/test/`: `market.test.ts`

**Steps**

- Rank in one pass over all matching properties. The factors and weights are constants in one file, which S4-12 copies into the policy.
- The same order for sellers on a page as the policy says. Payment is not a factor, and a test proves it.
- Limits for coordinates, area of a shape, number of corners and distance. A wrong value names its field.
- A card shows the price that matches the filter, then the range.
- Map: count squares in the database, at most 200 points, and no sample.
- After 1,000 results say so and suggest a filter. The estimate names its unit and that these are asking prices.

**Test:** 5,000 properties: each appears once over all pages. Compare the counts on the map with a plain count.

**Done:** The policy text and the constants are compared by a test.

**Way back:** The old order stays behind a setting for one release.

#### S2-34 Backup and restore

**Goal:** A backup holds everything, never runs twice, and a broken restore can start again.

**Size** L. **Waits for** S2-18. **Findings** OPS-03.

**Files**

- `apps/server/src/`: `backup.ts`
- `deploy/`: `marketplace-backup.service`
- `apps/server/test/`: `backup.test.ts`

**Steps**

- One run at a time, by a lock in the database. While it runs, deletions of files wait.
- Copy tables side by side with the same snapshot, then compare every file named in the database with the stored ones and list what is missing.
- Restore works in a new empty database, notes each finished step, and goes on after a stop. At the end it repeats the deletions from the list.
- Write the size, time and result where the monitoring reads it.

**Test:** Delete a file during a backup. Stop the restore after each step and start again. Restore an old one with a deleted person.

**Done:** A restore on another machine is done from the written steps alone.

**Way back:** Keep the last good version of the program beside the backups.

### Stage 3: Screens

#### S3-01 Offer page of the seller

**Goal:** A seller always sees what is missing and can put it right on the page.

**Size** L. **Waits for** S2-04, S2-07, S2-10, S2-13, S2-27, S2-30, S3-14. **Findings** LST-01, LST-02, LST-05, LST-06, LST-10, LST-12, LST-25, LST-29, PRV-01, PRV-13, ADM-17, LST-14.

**Files**

- `apps/web/app/[lang]/account/sections/`: `offer.tsx`, `offer-extras.tsx`
- `apps/web/app/[lang]/account/sections/offer/`: `steps.tsx`, `proof.tsx`, `terms.tsx`, `owner.tsx`, `video-check.tsx`, `checklist.tsx`, `removal.tsx`
- `apps/web/e2e/`: `offer.spec.ts`

**Steps**

- After each upload load the person and the offer again. Show expired checks with a new upload, and a note 30 days before.
- Offer only the papers that fit the role, with the registration number and a clear line that an Aadhaar card must be masked, how to get the masked copy, and that any other card is just as good.
- Do not save while a field is invalid. Show which field stops the listing.
- Let the seller edit an unpublished property, and open a preview.
- Show the true period for keeping papers, reason codes in both languages, and the road to an appeal.
- Book, move and join the video call for land, then book the staff visit. Show both as steps with their state.

**Test:** A brand-new owner, broker and builder, each from sign-up to public, in Hindi on a phone.

**Done:** No step needs a reload.

**Way back:** Take the change back. The server accepts both versions of the page.

#### S3-02 Settings of the account

**Goal:** All account rights are on one page and work.

**Size** L. **Waits for** S2-01, S2-20, S2-21, S2-23, S3-14. **Findings** ACC-02, ACC-05, ACC-06, ACC-10, PRV-04, PRV-05, PRV-06, NOT-07, NOT-08, LST-05.

**Files**

- `apps/web/app/[lang]/account/sections/`: `settings.tsx`
- `apps/web/app/[lang]/account/sections/settings/`: `profile.tsx`, `contacts.tsx`, `identity.tsx`, `passkeys.tsx`, `sessions.tsx`, `choices.tsx`, `nominee.tsx`, `data.tsx`
- `apps/web/e2e/`: `account.spec.ts`, `passkey.spec.ts`

**Steps**

- Second contact, fresh check, language of notices, renewal of the identity check.
- Consent with three answers. A correction form with field and value. The download with a list of what was left out.
- Deleting shows what goes, what stays and why, and the seven days.

**Test:** Each right in one browser test, in both languages.

**Done:** No right needs a message to support.

**Way back:** Take the change back.

#### S3-03 Calls on every page

**Goal:** A call rings wherever the person is, and ends when they leave.

**Size** M. **Waits for** S2-24. **Findings** CHT-02, CHT-03, CHT-09.

**Files**

- `apps/web/app/[lang]/account/sections/`: `call.tsx`
- `apps/web/components/`: `ringer.tsx`
- `apps/web/app/[lang]/account/[[...path]]/`: `page.tsx`
- `apps/web/lib/`: `live.ts`
- `apps/web/e2e/`: `+calls.spec.ts`

**Steps**

- Stop microphone and camera first, then tell the server. Send an end message when the page closes.
- Show Connecting, Reconnecting and No sound found, with a button to try again.
- The ringer takes its place from the page frame (S3-12) and names the chat and the property.

**Test:** Two browsers: call while the other reads a property, close the tab, lose the network for ten seconds.

**Done:** The sign of the microphone goes off within one second after End.

**Way back:** Take the change back.

#### S3-04 Chats and visits

**Goal:** Chats are complete and clear, and visits are confirmed by both sides.

**Size** L. **Waits for** S2-25, S2-26, S3-14. **Findings** CHT-04, CHT-07, CHT-11, CHT-14, TRU-02, PRV-17.

**Files**

- `apps/web/app/[lang]/account/sections/`: `chat.tsx`, `chat.module.css`, `messages.tsx`, `visits.tsx`
- `apps/web/app/[lang]/account/sections/chat/`: `list.tsx`, `thread.tsx`, `composer.tsx`, `visit-card.tsx`
- `apps/web/e2e/`: `contact.spec.ts`

**Steps**

- More pages, filter and search. A text that explains a block without saying who blocked.
- After a visit both sides answer in one tap. Show who still has to answer, and until when.
- Keep a message when sending fails, with a button to send again.
- Say plainly that phone numbers in a message are visible to the other person.

**Test:** 200 chats on a small phone. Both answers, and a disagreement.

**Done:** No dead end without a text.

**Way back:** Take the change back.

#### S3-05 Photos, videos and papers of an offer

**Goal:** The seller sees the state of each file and what to do.

**Size** M. **Waits for** S2-30, S2-31, S2-32. **Findings** MED-02, MED-03, MED-07, MED-09, LST-13.

**Files**

- `apps/web/app/[lang]/account/sections/`: `media-manager.tsx`, `media-manager.module.css`
- `apps/web/components/`: `document-upload.tsx`
- `apps/web/e2e/`: `+media.spec.ts`

**Steps**

- States: uploading, checking, waiting for a person, public, refused with reason. Space left.
- Order by dragging and by buttons, saved as one list. The mark for edited pictures cannot be removed when we set it.
- Wait and go on after a 503.

**Test:** Lose the network in the middle of a video. Order with the keyboard.

**Done:** No spinner without a text.

**Way back:** Take the change back.

#### S3-06 Other account pages

**Goal:** Notices, requests, reports, experts, saved items and offers are complete.

**Size** M. **Waits for** S2-13, S2-23, S2-26, S2-28, S2-29, S3-14. **Findings** TRU-02, TRU-07, NOT-02, NOT-10, CHT-14, LST-30, SRC-14, SRC-17.

**Files**

- `apps/web/app/[lang]/account/sections/`: `requests.tsx`, `reports.tsx`, `experts.tsx`, `notices.tsx`, `offers.tsx`, `saved.tsx`, `payments.tsx`
- `apps/web/e2e/`: `+account-lists.spec.ts`

**Steps**

- Add text and files to a report. Show its deadline and the officer.
- Experts by state, only when there are active ones.
- Mark one notice or all. One tap to confirm that an offer is still available.
- Payments stay hidden while fees are off.

**Test:** Each empty list, each full list, both languages.

**Done:** Each list has pages and an empty text.

**Way back:** Take the change back.

#### S3-07 Staff console and workspace

**Goal:** A reviewer can finish a day's work in the product.

**Size** L. **Waits for** S2-02, S2-03, S2-04, S2-05, S2-06, S2-07, S2-14, S2-27, S3-14. **Findings** ADM-08, ADM-09, ADM-10, ADM-11, ADM-12, ADM-18, ADM-20.

**Files**

- `apps/web/app/[lang]/staff/`: `console.tsx`, `decide.tsx`, `workspace.tsx`
- `apps/web/app/[lang]/staff/[[...path]]/`: `page.tsx`
- `apps/web/app/[lang]/staff/queues/`: `identity.tsx`, `authority.tsx`, `papers.tsx`, `offers.tsx`, `matches.tsx`, `signals.tsx`, `corrections.tsx`, `live-video.tsx`, `visits.tsx`, `complaints.tsx`, `approvals.tsx`
- `apps/web/e2e/`: `staff.spec.ts`

**Steps**

- Claim, release, pages and deadlines in each queue. Each case links to the workspace of the property.
- Every pass shows and asks its end date. A changed paper shows a warning and loads the new one.
- Buttons only for roles that may use them.
- Move the calls to answer reports into the workspace, with reason codes and a preview of the notice.
- A queue for staff visits with place, time and way there, made for a phone in the field.

**Test:** A full day in one browser test: identity, title, photos, a report, an appeal by another reviewer.

**Done:** No queue needs an id typed by hand.

**Way back:** Take the change back.

#### S3-08 Staff administration

**Goal:** Roles, rules, places, partners, orders and requests are handled with forms.

**Size** M. **Waits for** S2-01, S2-02, S2-06, S2-08, S2-21, S2-29, S3-14. **Findings** ADM-02, ADM-03, ADM-07, ADM-15, ADM-19, PRV-05, TRU-07, TRU-08.

**Files**

- `apps/web/app/[lang]/staff/`: `more.tsx`, `admin.tsx`, `duties.tsx`
- `apps/web/e2e/`: `+staff-admin.spec.ts`

**Steps**

- Rule sets as fields with the source and the date. Compare two versions side by side.
- Import of places with the list of differences. Opening a state shows what is still missing.
- Give and take away roles, reset a passkey, lift a ban, each with its second person.
- Apply a data correction. Partners with contact and end date of the licence.

**Test:** Two administrators open a test state together.

**Done:** No raw JSON field is left.

**Way back:** Take the change back.

#### S3-09 Listing form

**Goal:** An owner can finish a listing on a phone without help.

**Size** L. **Waits for** S2-12, S3-14. **Findings** LST-08, LST-09, LST-23, LST-26, LST-27, PRV-09, PRV-12, WEB-08, WEB-09, PRV-08.

**Files**

- `apps/web/app/[lang]/list/`: `list-form.tsx`, `page.tsx`
- `apps/web/components/`: `place-input.tsx`, `use.ts`
- `apps/web/e2e/`: `listing.spec.ts`

**Steps**

- The pin must be placed or confirmed by the person. Location errors have a text. Coordinates can be cleared and typed.
- Drawing has Undo, Done and Clear, and can be done with buttons.
- A match keeps Back and Continue, and offers Change my details. A private match says only that staff will look at it.
- Typing in the place field clears the old choice.
- Drafts are kept for each account, for seven days, without flat numbers and coordinates, and are cleared at sign-out.
- A separate field for the flat number. A name for a project.
- Before sending, say in plain words that everybody will see the exact place, and ask for a yes. The page shows the map as buyers will see it.

**Test:** Refuse the location. A false match. Two people at one computer. Hindi typing.

**Done:** Five people who never saw the site finish it on their own phone.

**Way back:** Take the change back. Old drafts are dropped.

#### S3-10 Property page

**Goal:** A buyer sees the facts, the full cost and a clear next step.

**Size** L. **Waits for** S2-17, S2-22, S2-25, S2-26, S3-14. **Findings** LST-17, LST-21, LST-22, PRV-08, PRV-10, CHT-13, SRC-16, TRU-09, WEB-07, ADM-08.

**Files**

- `apps/web/app/[lang]/property/[id]/`: `page.tsx`, `parts.tsx`, `property.module.css`, `seller-row.tsx`, `costs.tsx`, `facts.tsx`, `land.tsx`
- `apps/web/e2e/`: `+property.spec.ts`

**Steps**

- Costs with brokerage and other charges, one line each, with who gets it.
- Show the exact pin. Load the map only when it is near the screen or asked for, because each load is paid. Say what Not given means.
- Land without boundary, road access or land use shows Not given in the same place.
- Contact works without a random id from the browser, and keeps the text until it was sent.
- A closed page shows only what S2-22 allows.

**Test:** Each kind of property, a closed one, a frozen one, on a small phone, without scripts.

**Done:** Contact in two taps for a signed-in person.

**Way back:** Take the change back.

#### S3-11 Search page

**Goal:** People can narrow, move and share a search without losing it.

**Size** L. **Waits for** S2-33, S3-12, S3-13. **Findings** SRC-03, SRC-06, SRC-07, SRC-08, SRC-12, WEB-05.

**Files**

- `apps/web/app/[lang]/search/`: `page.tsx`, `parts.tsx`, `search.module.css`
- `apps/web/e2e/`: `+search.spec.ts`

**Steps**

- The address holds everything: filters, map area, drawn shape, order and page.
- A wrong value shows beside its field, and the rest stays.
- Wait 300 ms after a move before asking, and stop the older question.
- The filter panel has a clear state for screen readers. After the last page say what to change.

**Test:** Draw a shape, change a filter, change the language, share the address, go back.

**Done:** No action drops another choice.

**Way back:** Take the change back.

#### S3-12 Page frame

**Goal:** Header, menu and language work the same on each page.

**Size** M. **Waits for** S2-23, S3-03. **Findings** WEB-02, WEB-05, CHT-11, CHT-03.

**Files**

- `apps/web/components/`: `chrome.tsx`, `chrome.module.css`, `account-link.tsx`, `page.tsx`, `ui.module.css`, `scroll.tsx`
- `apps/web/app/[lang]/`: `layout.tsx`

**Steps**

- Put the ringer in the frame. Show the unread number.
- The language link carries the whole address with its filters.
- One menu at a time for screen readers. A mark for a restricted account with the way to appeal.
- This task owns ui.module.css. Other tasks put new styles in their own file.

**Test:** The language link on each kind of page. Keyboard only.

**Done:** No page loses its state on a change of language.

**Way back:** Take the change back.

#### S3-13 Map

**Goal:** The map can be used with keys, works on the built site and shows no foreign border.

**Size** L. **Waits for** S2-22, X-15. **Findings** WEB-03, WEB-06, WEB-10, MAP-01.

**Files**

- `apps/web/components/`: `map.tsx`, `map.module.css`, `land-map.tsx`, `land-map.module.css`
- `apps/web/`: `next.config.ts`
- `apps/web/lib/`: `+map-supplier.ts`
- `apps/web/e2e/`: `+map.spec.ts`

**Steps**

- Apply D-15: a paid supplier, hidden behind map-supplier.ts. No page speaks to the supplier directly. Write it for Mappls first, and keep the same small list of functions possible for Google Maps (section 9.1).
- Keep what the map can do today: points, groups, choosing a pin, a drawn search area and the boundary of land. On Google the drawing needs a separate library, because Google ended its own in May 2026.
- Load the supplier's code from its address and name that address in the page policy, so no package file changes here. The key works only for our own addresses.
- Count map loads, with an alarm at 70% of the budget for the month.
- Test pictures of the northern and eastern border at each zoom, against the official map. A difference stops the release.
- Buttons and keys for moving, zooming, choosing a point and drawing. Markers accept only addresses of our own site.
- A list of the same results for screen readers. A text when the map cannot load.
- Test on the built site that the map really appears.

**Test:** Pictures of the border. Keyboard only. The supplier is down, the key is refused, the budget is used up.

**Done:** The picture test runs on each change.

**Way back:** A setting changes the supplier. Without a key the pages show the list only.

#### S3-14 Forms and errors in both languages

**Goal:** No Hindi page shows an English error.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** WEB-01, LST-24.

**Files**

- `apps/web/components/`: `forms.tsx`
- `apps/web/lib/`: `api.ts`, `format.ts`, `format.test.ts`, `+api.test.ts`

**Steps**

- Fields read the code of an error from field-text.ts, with its numbers.
- Send If-Match on edits. Show the newer version when it changed.
- One way to show a limit, a 503, a restriction and a fresh check, with a button to go on.

**Test:** Each field code in both languages. A test that finds English words on Hindi pages.

**Done:** That test runs over all pages in S3-18.

**Way back:** Take the change back. The server still sends the English text.

#### S3-15 Sign-in, reports and legal pages

**Goal:** People can sign in with what is open, report anything, and read the final texts.

**Size** L. **Waits for** S2-02, S2-19, S2-28, S3-14. **Findings** ACC-01, PRV-07, TRU-01, TRU-02, TRU-03, TRU-04, LAW-01, OPS-08, ACC-13.

**Files**

- `apps/web/app/[lang]/sign-in/`: `page.tsx`, `sign-in.tsx`
- `apps/web/app/[lang]/report/`: `page.tsx`, `forms.tsx`
- `apps/web/components/`: `complaint.tsx`
- `apps/web/app/[lang]/trust/`: `page.tsx`
- `apps/web/app/[lang]/legal/[doc]/`: `page.tsx`
- `apps/web/lib/`: `+legal-texts.ts`
- `apps/web/app/[lang]/appeal/`: `+page.tsx`
- `apps/web/e2e/`: `+trust.spec.ts`

**Steps**

- Show only the ways to sign in that work. Ask for the new privacy notice when it changed.
- A banned person comes to the appeal page and nothing else.
- Reports with files, a copy, the deadline and the officer. Say that a message can be reported only from the chat.
- Read legal texts when the site is built. In production the build stops while a text holds a draft mark or an empty bracket.
- The trust page explains each number.

**Test:** A ban and its appeal. A build with a draft text.

**Done:** A visitor can report a property in less than one minute.

**Way back:** Take the change back. The stop for draft texts stays.

#### S3-16 Photo viewer and cards

**Goal:** Pictures work with keys, on slow phones and for screen readers.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** WEB-04.

**Files**

- `apps/web/components/`: `gallery.tsx`, `panorama.tsx`, `viewer.module.css`, `property-card.tsx`, `property-card.module.css`

**Steps**

- Say the position, for example 3 of 12. Show a loading sign and an error text.
- Pause and stop for 360 videos. Stop everything when the viewer closes.
- Good alternative texts on cards, with type, bedrooms and place.

**Test:** Keyboard only. Reduced motion. A picture that is missing.

**Done:** No fault in the accessibility check.

**Way back:** Take the change back.

#### S3-17 Public pages and texts

**Goal:** Each public text is true, and each small page is complete.

**Size** M. **Waits for** S2-08, S2-09, S2-12, S2-17, S2-25, S2-33, S2-23. **Findings** LST-09, LST-16, SRC-11, SRC-14, NOT-08, WEB-05, WEB-06, WEB-07, WEB-09, WEB-11, WEB-12, TRU-09, LAW-04, PRV-17.

**Files**

- `apps/web/app/[lang]/`: `page.tsx`, `page.module.css`, `error.tsx`, `not-found.tsx`
- `apps/web/app/[lang]/compare/`: `page.tsx`
- `apps/web/app/[lang]/projects/`: `page.tsx`, `projects.module.css`
- `apps/web/app/[lang]/prices/`: `page.tsx`, `prices.module.css`
- `apps/web/app/[lang]/tools/`: `page.tsx`, `tools.tsx`, `tools.module.css`
- `apps/web/app/[lang]/commercial/`: `page.tsx`
- `apps/web/app/[lang]/guides/`: `page.tsx`
- `apps/web/app/[lang]/rera/`: `page.tsx`
- `apps/web/app/[lang]/seller/[id]/`: `page.tsx`
- `apps/web/app/[lang]/locality/[id]/`: `page.tsx`
- `apps/web/app/[lang]/shared-visit/[token]/`: `page.tsx`
- `apps/web/app/[lang]/[...missing]/`: `page.tsx`
- `apps/web/lib/`: `copy.ts`, `copy.test.ts`, `compare.ts`, `site.ts`
- `apps/web/components/`: `home-sections.tsx`, `home-sections.module.css`, `message.module.css`
- `apps/web/public/`: `sw.js`
- `apps/web/e2e/`: `public.spec.ts`, `landing.spec.ts`

**Steps**

- Go through each sentence that promises a check, and make it say exactly what the code does.
- Mark examples as examples. Rename the RERA link. Show project names.
- Comparison without 1970 and with Remove. The error page tries again without a full reload.
- The browser notice handler accepts bad data and takes the site name from the message.
- Delete message.module.css. The site name comes from one setting.

**Test:** A list of all promises with the test that proves each one.

**Done:** Each promise on the home page has a named test.

**Way back:** Take the change back.

#### S3-18 Journeys on a phone and in Hindi

**Goal:** The whole product is tried as Raipur will use it.

**Size** L. **Waits for** S3-01, S3-02, S3-04, S3-05, S3-06, S3-07, S3-08, S3-09, S3-10, S3-11, S3-15, S3-16, S3-17. **Findings** OPS-05.

**Files**

- `apps/web/e2e/`: `+hindi-phone.spec.ts`, `+english-words.spec.ts`, `+whole-journey.spec.ts`, `people.ts`, `stack.ts`
- `apps/server/src/`: `demo.ts`

**Steps**

- One journey for each: owner of a house, broker with an owner's yes, builder with a project, seller of a plot, tenant, buyer, visitor with a complaint, person who leaves.
- Run them on a small Android size, in Hindi, with a slow network, and once with a screen of 200% text.
- Search all Hindi pages for English words that are not names.

**Test:** The journeys themselves.

**Done:** All eight journeys pass three times in a row.

**Way back:** Tests only.

### Stage 4: Speed and safety at scale

#### S4-01 Migration 010 and shared lists for stage 4

**Goal:** Stage 4 needs no other task to touch the shared lists.

**Size** S. **Waits for** nothing beyond the opening of the stage. **Findings** none, preparation.

**Files**

- `database/`: `+010_search_row.sql`
- `apps/server/src/`: `db-types.ts`, `errors.ts`, `settings.ts`, `templates.ts`
- `apps/web/lib/`: `types.ts`, `text.ts`
- `apps/server/`: `package.json`
- `apps/web/`: `package.json`
- top folder: `pnpm-lock.yaml`
- `database/tests/`: `+010_search_row_test.sql`

**Steps**

- One prepared row for each public property: words, place, type, prices, area, bedrooms, order value, map square, last change. Indexes for each common filter and for words.
- A trigger only marks a property as changed. The worker builds the row.
- Add the packages for object storage and load tests, the metric names and the last error codes. Take out the old map package.

**Test:** Rule tests. A build of the row for all demonstration properties equals the live query.

**Done:** Stage 4 cards name nothing that is missing here.

**Way back:** Only additions. The table can be emptied and built again.

#### S4-02 Fast search with words

**Goal:** Search by words answers in less than 500 ms with a million properties.

**Size** L. **Waits for** S4-01. **Findings** SRC-01, SCA-02, SRC-02.

**Files**

- `apps/server/src/modules/search/`: `filters.ts`, `query.ts`, `routes.ts`
- `apps/server/src/modules/`: `market.ts`
- `apps/server/src/`: `+search-row.ts`, `clock.ts`
- `apps/server/src/clock/`: `+search-row.ts`
- `apps/web/app/[lang]/search/`: `page.tsx`, `parts.tsx`
- `apps/server/test/search/`: `+words.test.ts`, `+row.test.ts`

**Steps**

- The worker builds rows within ten seconds after a change, and all rows each night, with a list of differences.
- A text field understands place, project, builder, landmark, type, bedrooms and price in English, Hindi and mixed spelling, for example "2 bhk shankar nagar under 40 lakh".
- Show how the text was understood, as filters that can be removed.
- Suggest which filter to drop from one query, not from thirteen.

**Test:** 200 real search texts with the expected result. The rows against the live query after 10,000 random changes.

**Done:** The plan of each query uses an index at a million rows.

**Way back:** A setting goes back to the live query.

#### S4-03 Cached public pages

**Goal:** A public page costs a database visit only after a change.

**Size** L. **Waits for** S4-02. **Findings** SCA-01.

**Files**

- `apps/web/lib/`: `server-api.ts`
- `apps/web/app/[lang]/`: `page.tsx`
- `apps/web/app/[lang]/property/[id]/`: `page.tsx`
- `apps/web/app/[lang]/locality/[id]/`: `page.tsx`
- `apps/web/app/[lang]/projects/`: `page.tsx`
- `apps/web/app/[lang]/prices/`: `page.tsx`
- `apps/web/app/refresh/`: `+route.ts`
- `apps/server/src/`: `+public-change.ts`, `publishing.ts`
- `apps/server/src/modules/`: `properties.ts`
- `apps/server/test/`: `+public-change.test.ts`

**Steps**

- Keep home, property, place, project and price pages for a time, each with a name for the property or place.
- One function tells the site which names changed. It is called after the save, through the queue, and tried again if it fails.
- The personal part (saved, my chat, my offer) is asked for by the browser.
- A removed property leaves the cache within ten seconds. If that fails, an alarm goes off.

**Test:** Remove a property while 50 people read it. The site is off when the message comes.

**Done:** 95 of 100 visits to public pages need no database.

**Way back:** A setting makes the time zero.

#### S4-04 Live connections at scale

**Goal:** 20,000 open connections work on two servers.

**Size** M. **Waits for** S4-01. **Findings** SCA-04.

**Files**

- `apps/server/src/modules/`: `live-socket.ts`
- `apps/server/src/`: `live.ts`
- `apps/web/lib/`: `live.ts`
- `apps/server/test/`: `live-socket.test.ts`

**Steps**

- Keep a list by person, so an event goes only to the right connections. Send small events, and let the page ask for the content.
- Wait a random time before coming back, up to 60 seconds. Close politely when a server stops.
- No connection for visitors who do not need one.

**Test:** 20,000 connections with 200 events each second. A server restart.

**Done:** Memory and delay are inside the targets of section 3.8.

**Way back:** Take the change back.

#### S4-05 Row rules on all private tables

**Goal:** A forgotten condition in a query cannot show another person's data.

**Size** L. **Waits for** S4-02, S4-03, S4-04, S4-08, S4-13. **Findings** PRV-16, PRV-19.

**Files**

- `database/`: `+011_row_rules.sql`
- `database/tests/`: `+011_row_rules_test.sql`
- `apps/server/test/`: `+row-rules.test.ts`

**Steps**

- Turn on rules for notices, saved items, comparisons, saved searches, contacts, sessions, checks, offers in draft, complaints, payments, requests, corrections and signals.
- A test reads all tables from the database. Each is public, private with a rule, or staff only, and nothing else is accepted.
- This task runs alone, because it can break any query. Nothing else is merged on the server side while it is open.

**Test:** Two people and each table: read, change and delete the other person's row. Then the whole set and the load test.

**Done:** The list of tables without a kind is empty.

**Way back:** A prepared migration turns off the rules for one table. It takes the next free number.

#### S4-06 Found by search engines, shown when shared

**Goal:** Pages for city, place and type appear in search engines and look good when shared.

**Size** L. **Waits for** S4-02, S4-03. **Findings** SEO-01.

**Files**

- `apps/web/app/`: `sitemap.ts`, `robots.ts`
- `apps/server/src/modules/search/`: `sitemap.ts`
- `apps/web/app/[lang]/`: `layout.tsx`
- `apps/web/app/[lang]/property/[id]/`: `page.tsx`
- `apps/web/app/[lang]/locality/[id]/`: `page.tsx`
- `apps/web/app/[lang]/projects/`: `page.tsx`
- `apps/web/app/[lang]/search/`: `page.tsx`
- `apps/web/app/[lang]/seller/[id]/`: `page.tsx`
- `apps/web/lib/`: `+page-data.ts`
- `apps/web/app/[lang]/in/[...place]/`: `+page.tsx`
- `apps/web/app/share-picture/`: `+route.tsx`
- `apps/web/e2e/`: `+page-data.spec.ts`

**Steps**

- One helper gives title, text, main address, both languages and share picture for each page.
- Pages like Flats for sale in Shankar Nagar, Raipur, only when there are at least five real listings, with prices and local facts.
- Readable addresses with the id at the end. Old addresses still work.
- Site lists in groups of 10,000, with the date of the last change, and an old copy when the API is down.
- Structured data only with facts that the page shows. Never the exact place of a home.

**Test:** Each kind of page in both languages. A removed property says gone, not found.

**Done:** The test tools of the large search engines show no error on staging.

**Way back:** New addresses can be sent back to the old ones.

#### S4-07 Servers that can grow

**Goal:** Two servers for the program, a database with a standby, and one road to deploy and go back.

**Size** L. **Waits for** S4-01, S4-08. **Findings** SCA-09, SCA-03, OPS-11.

**Files**

- `deploy/`: `Caddyfile`, `marketplace-api.service`, `marketplace-worker.service`, `marketplace-web.service`, `README.md`, `clamd.conf`, `turnserver.conf`, `+pgbouncer.ini`, `+release.sh`, `+roll-back.sh`
- `apps/server/src/`: `db.ts`
- `deploy/servers/`: `+README.md`
- `apps/server/test/`: `+pool.test.ts`

**Steps**

- PgBouncer, several API processes, limits on memory and files, and separate workers for sending and for media.
- Limits at the edge for each address and for known robots, with a longer list for search engines.
- An internal address for the figures. Secrets come from a protected store, not from a file in the project.
- Release: checks, migration that only adds, one server after the other, a short test, and back with one command.

**Test:** Release and go back on staging while people use it. Stop one server.

**Done:** A release causes no failed request.

**Way back:** roll-back.sh, tried on every release.

#### S4-08 Files in shared storage

**Goal:** Each server sees every file, and the API no longer carries pictures.

**Size** L. **Waits for** S4-01. **Findings** MED-06, PRV-15.

**Files**

- `apps/server/src/`: `files.ts`, `take-down.ts`, `processing.ts`, `+object-store.ts`, `+move-files.ts`, `env.ts`
- `apps/server/src/modules/`: `media.ts`
- `deploy/`: `site.env.example`
- `apps/server/test/`: `+object-store.test.ts`

**Steps**

- One small interface with two forms: local folder and object storage in India. Public and private files are in different stores with different keys.
- Uploads go in parts straight to the store with a signed address that ends soon.
- The edge serves public files. Private ones go only through the API or a five-minute address.
- A tool copies old files, compares each hash, and can go on after a stop.

**Test:** Both forms run the same tests. A store that is down for one minute.

**Done:** The API serves no public picture in production.

**Way back:** Keep both copies until one release after the move.

#### S4-09 Less than five minutes of loss

**Goal:** A lost server or region costs at most five minutes of data and four hours of time.

**Size** M. **Waits for** S4-07, S4-08. **Findings** OPS-09, OPS-03.

**Files**

- `apps/server/src/`: `backup.ts`
- `deploy/`: `marketplace-backup.timer`, `marketplace-backup.service`, `+database-log-copy.md`
- `docs/`: `+17-recovery.md`

**Steps**

- Copy the database log all the time to a second place in India, with its own keys that the main servers cannot delete.
- Copy new files at the same pace. Keep daily copies for 35 days and monthly ones as the lawyer decides.
- Write the steps for a lost server, a lost region, a deleted table and a stolen key.

**Test:** Restore to a chosen minute on an empty server.

**Done:** The time and the loss are measured and written down.

**Way back:** The nightly backup goes on.

#### S4-10 Page policy without open doors

**Goal:** A script that somebody manages to insert does not run.

**Size** M. **Waits for** S4-06, S4-07. **Findings** OPS-07.

**Files**

- `apps/web/`: `next.config.ts`, `+proxy.ts`
- `apps/web/e2e/`: `+page-policy.spec.ts`
- `deploy/`: `Caddyfile`

**Steps**

- A new number for each page and only our own exact addresses. Pages from the cache get theirs by hash or are filled at the edge.
- HSTS on every answer. Collect reports of broken rules without personal data.
- Begin in report mode for one release.

**Test:** Insert a test script in each kind of page. All journeys with the strict policy.

**Done:** No report from our own pages for seven days.

**Way back:** Back to report mode by a setting.

#### S4-11 Proof of speed

**Goal:** The targets are measured on a server like the real one.

**Size** L. **Waits for** S4-02, S4-03, S4-04, S4-05, S4-07, S4-08, S4-10. **Findings** SCA-10.

**Files**

- `load/`: `+README.md`, `+million.ts`, `+public.js`, `+search.js`, `+chat.js`, `+upload.js`
- `docs/`: `+18-speed.md`

**Steps**

- A million properties, three million offers and five million messages, made by a script.
- Mixed use: reading, searching, chatting and uploading. Then one hour at twice the expected peak, and one sudden jump.
- Write down the numbers, the slowest queries and the first limit that breaks.

**Test:** The scripts. A smaller run each night on staging.

**Done:** Every target of section 3.8 is met, or the owner has accepted the difference in writing.

**Way back:** Tests only.

#### S4-12 Documents that match the product

**Goal:** The documents say what is true on this day.

**Size** M. **Waits for** S4-05, S4-06, S4-07, S4-09, S4-10, S4-11, S4-13. **Findings** DOC-01, SRC-15, SRC-04.

**Files**

- top folder: `README.md`
- `docs/`: `02-product-plan.md`, `03-requirements.md`, `04-architecture.md`, `05-platform-requirements.md`, `06-data-model.md`, `07-api.md`, `08-screens.md`, `09-privacy-security.md`, `10-testing-operations.md`, `11-build-plan.md`, `12-real-estate-plan.md`, `13-launch-readiness-plan.md`
- `docs/legal/`: `listing-ranking-policy.md`
- `scripts/`: `+check-docs.mjs`

**Steps**

- Fold in the notes from docs/changes. Go through each claim in DOC-01.
- The table of tables, the list of routes and the ranking factors are made by a script from the code, and a check fails when they differ.

**Test:** check-docs.mjs in the workflow.

**Done:** No sentence says "built" without a test or a file behind it.

**Way back:** Text only.

#### S4-13 Watching the service

**Goal:** A person hears of a problem before the users do.

**Size** M. **Waits for** S4-01, S4-02. **Findings** OPS-10, OPS-06.

**Files**

- `apps/server/src/`: `metrics.ts`, `http.ts`, `log-files.ts`
- `apps/server/src/clock/`: `on-call.ts`
- `deploy/`: `+alerts.yml`
- `docs/`: `+16-runbooks.md`
- `apps/server/test/`: `+metrics.test.ts`

**Steps**

- Figures for the targets, queues, late jobs, messages by result, refusals, disk, backups and waiting cases.
- An outside watcher expects a sign of life each minute, and calls by a second way.
- One page for each alarm: what it means, what to do first, whom to tell. Pages for a data incident with the six-hour and 72-hour reports.
- Logs without names, numbers, addresses or message texts, checked by a test.

**Test:** Cause each alarm once on staging.

**Done:** Each alarm has a page and an owner.

**Way back:** Take the change back.

### Stage 5: Pilot and opening

#### S5-01 Staging and production

**Goal:** Two equal places, built from the written steps.

**Size** L. **Waits for** S4-07, S4-08, S4-09, X-01, X-03. **Findings** OPS-11.

**Files**

- `docs/`: `+19-environments.md`

**Steps**

- Build staging, then production, from the written steps, by a second person.
- Access to production only through a passkey, for a limited time, with a record.

**Test:** Build staging twice from nothing.

**Done:** No manual step is missing in the text.

**Way back:** Staging can be thrown away.

#### S5-02 Full rehearsal from an empty database

**Goal:** The real road to the first public listing works in production form.

**Size** M. **Waits for** S5-01, X-02, X-11. **Findings** ADM-01, NOT-01.

**Files**

- `docs/`: `+20-rehearsal.md`

**Steps**

- Migrate, prepare, two administrators, two reviewers, rule set, places, first owner, first plot with a video call and a staff visit, first chat, first visit, first report, first appeal, first deletion.
- Real SMS, real email, real calls over a mobile network.

**Test:** The list, signed by two people.

**Done:** No step used a demonstration switch or a database command.

**Way back:** Empty staging again.

#### S5-03 Recovery drill

**Goal:** The team has recovered the service before it has to.

**Size** M. **Waits for** S5-01. **Findings** OPS-03, OPS-09.

**Files**

- `docs/`: `+21-drills.md`

**Steps**

- Lose a server, the main database, the file store, a key and a region, one after the other. Practise a data incident with both reports.

**Test:** Time and loss of each, against section 3.8.

**Done:** Two different people have done each drill.

**Way back:** Staging only.

#### S5-04 Outside security test

**Goal:** Somebody who did not build it tries to break it.

**Size** L. **Waits for** S5-01, S5-02, X-10. **Findings** EXT-03.

**Files**

- `docs/`: `+22-security-test.md`

**Steps**

- Give the testers accounts of every role and this register. Ask them first about access between accounts, staff routes, uploads, live connections and sign-in.
- One person owns the corrections, each as a small task under the rules of section 4.

**Test:** The testers check each correction again.

**Done:** No open Critical or High.

**Way back:** Not needed.

#### S5-05 Accessibility and phones

**Goal:** People with a screen reader, large text or an old phone can use the site.

**Size** M. **Waits for** S5-01, X-10. **Findings** EXT-03.

**Files**

- `docs/`: `+23-accessibility.md`

**Steps**

- A check by people, with a screen reader in Hindi and in English. Ten phones that are common in Raipur, on a mobile network.

**Test:** The eight journeys of S3-18 by hand.

**Done:** No blocking fault. The rest has a date.

**Way back:** Not needed.

#### S5-06 Legal texts and state rules

**Goal:** The texts and rules are final, signed and in both languages.

**Size** M. **Waits for** S5-01, X-04, X-05, X-12. **Findings** LAW-01, LAW-02, LAW-03, LAW-04, PRV-20, TRU-10.

**Files**

- `docs/legal/`: `privacy-notice.md`, `terms-of-use.md`, `grievance-policy.md`, `listing-ranking-policy.md`, `+suppliers.md`
- `docs/legal/hi/`: `+privacy-notice.md`, `+terms-of-use.md`, `+grievance-policy.md`, `+listing-ranking-policy.md`

**Steps**

- Put in the lawyer's texts, the names of the company and the officers, and the way to the Grievance Appellate Committee.
- List each supplier with purpose, data and place. The map supplier sees the internet address of each visitor who opens a map.
- Say in the privacy notice that the exact place of a listing is public, and that a masked Aadhaar card shows us the last four digits.
- Two administrators enter the reviewed rule set of Chhattisgarh as version 2 and open the state on staging first.
- Compare each promise in the texts with a test or a setting, above all periods and ranking.

**Test:** The production build passes its check for drafts.

**Done:** The lawyer has signed each file by version number.

**Way back:** A new version, never an edit of an accepted one.

#### S5-07 First hundred real listings

**Goal:** The site is not empty on the first day, and the work of checking is measured.

**Size** L. **Waits for** S5-02, S5-06, X-07, X-14. **Findings** EXT-04.

**Files**

- `docs/`: `+24-pilot.md`

**Steps**

- Enter 100 real properties with their owners: homes, plots, rent and at least two projects.
- Measure minutes for each check, reasons for refusals and calls for help.

**Test:** Twenty of them are checked again by a second reviewer.

**Done:** Fewer than 1 in 20 has a wrong fact.

**Way back:** Owners can take their listing back.

#### S5-08 Closed pilot

**Goal:** Real people use it, with a small door.

**Size** L. **Waits for** S5-03, S5-04, S5-05, S5-07. **Findings** none, preparation.

**Files**

- `docs/`: `24-pilot.md`

**Steps**

- Invite about 200 people. Look each week at contact, answer, visit, report and time to publish.
- Look again at D-02, D-03, D-07 and the limits with the numbers: complaints about exact pins, sellers who stop at that question, and days that land waits for a visit.

**Test:** The targets for the pilot in section 12.3.

**Done:** Two weeks in a row meet them, without an open Critical or High.

**Way back:** Close the door by one switch. The data stays.

#### S5-09 Public opening in Raipur

**Goal:** Open, with a way back.

**Size** S. **Waits for** S5-08, S4-12. **Findings** none, preparation.

**Files**

- `docs/`: `+25-opening.md`

**Steps**

- Go through the list of section 12.4 and sign it.
- Open for search engines last, after one quiet week.

**Test:** The list.

**Done:** One month inside the targets.

**Way back:** The switch for new accounts, and roll-back.sh.

### Stage 6: Growth

#### S6-01 Migration 012 and shared lists for stage 6

**Goal:** Growth work starts without waiting for each other.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** none, preparation.

**Files**

- `database/`: `+012_growth.sql`
- `apps/server/src/`: `db-types.ts`, `errors.ts`, `settings.ts`, `templates.ts`, `app.ts`
- `apps/web/lib/`: `types.ts`, `text.ts`
- `apps/web/app/[lang]/account/[[...path]]/`: `page.tsx`
- `apps/server/`: `package.json`
- `apps/web/`: `package.json`
- top folder: `pnpm-lock.yaml`
- `apps/server/src/modules/`: `+projects.ts`, `+organisations.ts`, `+bulk-import.ts`, `+leads.ts`, `+locality-reviews.ts`
- `database/tests/`: `+012_growth_test.sql`

**Steps**

- Tables and columns for unit types, commercial facts, organisations and members, imports, leads, locality reviews, landmarks with travel time, video copies.
- Register the new modules and account pages as empty files.

**Test:** Rule tests and an upgrade from a copy of production.

**Done:** Stage 6 cards name nothing that is missing here.

**Way back:** Only additions.

#### S6-02 More filters

**Goal:** Buyers can choose what every rival offers.

**Size** M. **Waits for** S6-01. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/search/`: `filters.ts`, `query.ts`
- `apps/server/src/`: `search-row.ts`
- `apps/web/app/[lang]/search/`: `page.tsx`, `parts.tsx`
- `apps/server/test/search/`: `+facets.test.ts`

**Steps**

- Exact bedrooms, bathrooms, furnishing, floor, age, parking, facing, ready or being built, posted since, checked only, owner only, brokerage or none.
- Show the number of results beside each choice. Never a filter for religion, caste or food.

**Test:** Each filter with an index. The numbers against the results.

**Done:** The targets for speed still hold.

**Way back:** Each filter has a switch.

#### S6-03 Projects with unit types

**Goal:** A builder can show a whole project, and a buyer can compare its flats.

**Size** L. **Waits for** S6-01. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `projects.ts`
- `apps/web/app/[lang]/projects/`: `page.tsx`, `projects.module.css`
- `apps/web/app/[lang]/projects/[id]/`: `+page.tsx`
- `apps/web/app/[lang]/list/`: `list-form.tsx`
- `apps/server/src/modules/offers/`: `create.ts`
- `apps/server/src/`: `matching.ts`
- `apps/server/test/`: `+projects.test.ts`

**Steps**

- Unit types with size, plan, price and number left, each with its date. State of the building work with photos and date. All registration numbers with their end.
- A flat joins its project by tower and number.

**Test:** A project with three registrations and twenty types.

**Done:** No price without a date.

**Way back:** The project page falls back to the property page.

#### S6-04 Facts for shops and offices

**Goal:** A business finds the facts it needs.

**Size** M. **Waits for** S6-03. **Findings** none, preparation.

**Files**

- `apps/web/app/[lang]/commercial/`: `page.tsx`
- `apps/web/app/[lang]/list/`: `list-form.tsx`
- `apps/server/src/modules/offers/`: `create.ts`
- `apps/web/app/[lang]/property/[id]/`: `facts.tsx`
- `apps/server/test/`: `+commercial.test.ts`

**Steps**

- Carpet and built-up area, floor plate, power, lifts, parking, fire approval, lock-in, yearly increase, fit-out, former use.

**Test:** Rent for each square foot is right with each kind of area.

**Done:** Not given is shown for each missing fact.

**Way back:** The fields are optional.

#### S6-05 Organisations and teams

**Goal:** A broker's or builder's office works as a team with one identity.

**Size** L. **Waits for** S6-01. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `organisations.ts`
- `apps/web/app/[lang]/account/sections/`: `+team.tsx`
- `apps/server/src/modules/offers/`: `shared.ts`, `list.ts`
- `apps/server/test/`: `+organisations.test.ts`

**Steps**

- Owner, manager and member, with rights for listings, chats and numbers. The registration belongs to the organisation.
- A listing and its chats can be handed over when a person leaves. Each message shows which person wrote it.
- Staff sign-in through the office's own account system comes later, on the same tables.

**Test:** A member who left can open nothing. Rights for each role.

**Done:** Row rules cover the new tables.

**Way back:** The feature switch.

#### S6-06 Many listings at once

**Goal:** An office can bring 500 listings in a day, with the same checks.

**Size** L. **Waits for** S6-03, S6-05. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `bulk-import.ts`
- `apps/web/app/[lang]/account/sections/`: `+bulk.tsx`
- `apps/server/test/`: `+bulk-import.test.ts`
- `docs/`: `+26-import-format.md`

**Steps**

- A file with a template in both languages. A test run shows each error by row. Matches go through the same review.
- Pictures by name in one archive. A limit for each day, by how good earlier listings were.

**Test:** 500 rows with every kind of error. The same file twice.

**Done:** No imported listing skips a check.

**Way back:** One import can be taken back as a whole.

#### S6-07 Leads and results for sellers

**Goal:** A seller sees who asked, who waits, and what works.

**Size** L. **Waits for** S6-05. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `leads.ts`
- `apps/web/app/[lang]/account/sections/`: `offers.tsx`, `messages.tsx`, `+leads.tsx`, `notices.tsx`
- `apps/server/test/`: `+leads.test.ts`

**Steps**

- States: new, answered, visit, talking about price, closed. Notes and reminders stay private to the office.
- Time to first answer, shown on the seller page when it is good.
- Views, saves, contacts and visits by week. An export without phone numbers.

**Test:** Counts against the tables. A member without the right.

**Done:** A broker with 100 chats finds the ones that wait in one tap.

**Way back:** The feature switch.

#### S6-08 Installed on the phone

**Goal:** The site can be put on the home screen and send notices, on iPhone too.

**Size** M. **Waits for** S6-01. **Findings** NOT-13.

**Files**

- `apps/web/app/`: `+manifest.ts`
- `apps/web/public/icons/`: `+README.md`
- `apps/web/public/`: `sw.js`
- `apps/web/app/[lang]/account/sections/settings/`: `choices.tsx`
- `apps/web/components/`: `+install-hint.tsx`
- `apps/web/app/[lang]/`: `layout.tsx`
- `apps/web/e2e/`: `+install.spec.ts`

**Steps**

- Name, icons and start page in both languages. A page for no network with the saved list.
- Ask for notices only after a useful act, such as the first saved search. A short guide for iPhone.

**Test:** Android and iPhone by hand, notice while closed.

**Done:** A person with the installed site gets a new message within one minute.

**Way back:** Remove the manifest. The site works as before.

#### S6-09 Reasons to come back

**Goal:** People see price drops, similar homes and what they looked at.

**Size** L. **Waits for** S6-02, S6-04, S6-08. **Findings** none, preparation.

**Files**

- `apps/server/src/clock/`: `alerts.ts`
- `apps/server/src/modules/`: `properties.ts`
- `apps/server/src/modules/search/`: `searches.ts`
- `apps/web/app/[lang]/property/[id]/`: `page.tsx`
- `apps/web/app/[lang]/account/sections/`: `saved.tsx`
- `apps/web/components/`: `+similar.tsx`, `+recent.tsx`
- `apps/server/test/`: `+similar.test.ts`

**Steps**

- A notice for a lower price or a new state of a saved property. Similar homes by place, type, size and price, with the reason shown.
- Recently seen stays on the device only. A good share picture and text for messengers.

**Test:** A price that goes up and down in one day. No similar home that is hidden.

**Done:** Payment has no influence, and a test proves it.

**Way back:** Each part has a switch.

#### S6-10 Reviews of a locality

**Goal:** Residents tell what a place is like.

**Size** L. **Waits for** S6-01. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `locality-reviews.ts`
- `apps/web/app/[lang]/locality/[id]/`: `page.tsx`, `+reviews.tsx`
- `apps/server/test/`: `+locality-reviews.test.ts`

**Steps**

- Water, power, noise, roads, safety and transport, with the date and how we know the person lives or lived there.
- The same checks for words, reports and appeals as other reviews. No average below five reviews.

**Test:** Ten accounts from one device.

**Done:** Each review shows how it was checked.

**Way back:** The feature switch.

#### S6-11 Checks that scale

**Goal:** Simple cases are decided by a supplier, difficult ones by people.

**Size** L. **Waits for** S6-01, X-06, X-13. **Findings** EXT-01.

**Files**

- `apps/server/src/`: `+identity-supplier.ts`, `+rera-register.ts`
- `apps/server/src/modules/staff/`: `verifications.ts`
- `apps/web/app/[lang]/account/sections/settings/`: `identity.tsx`
- `apps/web/app/[lang]/staff/queues/`: `identity.tsx`
- `apps/server/test/`: `+identity-supplier.test.ts`

**Steps**

- Identity through a licensed supplier with consent. Keep only the result, date and reference, never the number or the card.
- A daily look at registered agents and projects, where the state allows it, with a copy of what was seen.
- Three levels: clear cases pass, unclear ones go to one reviewer, risky ones to two.

**Test:** The supplier is down, slow or wrong. A name with another spelling.

**Done:** At least 70 of 100 identity checks need no reviewer, and the sample of 5 in 100 shows no wrong pass.

**Way back:** Everything goes to people again by a switch.

#### S6-12 Videos and iPhone photos

**Goal:** Every common phone file is accepted and plays quickly.

**Size** L. **Waits for** S6-01. **Findings** MED-04.

**Files**

- `apps/server/src/`: `processing.ts`, `media-formats.ts`, `+media-worker.ts`
- `deploy/`: `+marketplace-media.service`
- `apps/web/app/[lang]/account/sections/`: `media-manager.tsx`
- `apps/web/components/`: `gallery.tsx`
- `apps/server/test/media/`: `+convert.test.ts`

**Steps**

- Convert in a worker of its own without network access and with limits on time and memory.
- Two sizes of each video and a still picture. HEIC and WebM are accepted.

**Test:** Twenty phones. A file made to break the converter.

**Done:** A video starts within two seconds on 4G.

**Way back:** The old rules for files.

#### S6-13 Landmarks and travel time

**Goal:** Buyers see the real way to school, hospital and work.

**Size** M. **Waits for** S6-01, X-07. **Findings** SRC-16.

**Files**

- `apps/server/src/modules/`: `places.ts`
- `apps/server/src/`: `+travel-time.ts`
- `apps/web/app/[lang]/property/[id]/`: `parts.tsx`
- `apps/server/test/`: `+travel-time.test.ts`

**Steps**

- Landmarks from a source with a licence, with its date. Travel time by car, two-wheeler and bus where data exists, from the supplier of the map if its terms allow it.
- Compare the typed address with the pin through the same supplier, as a hint for the reviewer.
- Save results only as long as the supplier allows. Google allows 30 days for coordinates.

**Test:** The supplier is down. A result that is too old is asked for again.

**Done:** Each distance says how it was made.

**Way back:** Straight lines as before.

#### S6-14 Linked accounts

**Goal:** Staff see when many accounts are one person.

**Size** M. **Waits for** S6-11. **Findings** TRU-05.

**Files**

- `apps/server/src/clock/`: `signals.ts`
- `apps/web/app/[lang]/staff/queues/`: `signals.tsx`
- `apps/server/test/clock/`: `+signals.test.ts`

**Steps**

- Same device, paper, picture, contact or text, as a score with reasons. A person always decides.
- Wrong results are kept to correct the rules. A look every three months at who is hit more often.

**Test:** A family with one phone. An office with one address.

**Done:** No automatic punishment.

**Way back:** The signal has a switch.

### Stage 7: Money and reach

#### S7-01 Migration 013 and shared lists for stage 7

**Goal:** The money and expansion work starts from one common step.

**Size** M. **Waits for** nothing beyond the opening of the stage. **Findings** none, preparation.

**Files**

- `database/`: `+013_money_and_reach.sql`
- `apps/server/src/`: `db-types.ts`, `errors.ts`, `settings.ts`, `templates.ts`, `app.ts`, `env.ts`
- `apps/web/lib/`: `types.ts`, `text.ts`
- `apps/server/`: `package.json`
- `apps/web/`: `package.json`
- top folder: `pnpm-lock.yaml`
- `apps/server/src/modules/`: `+partners.ts`, `+rent-papers.ts`, `+shared-living.ts`
- `database/tests/`: `+013_money_and_reach_test.sql`

**Steps**

- Tables for payment events, tax invoices, advert views, masked calls, rent papers, shared living, registered prices, partner keys and their events.

**Test:** Rule tests and an upgrade from a copy of production.

**Done:** Stage 7 cards name nothing that is missing here.

**Way back:** Only additions.

#### S7-02 Payments, invoices and refunds

**Goal:** Money comes in, goes back and is counted right, or not at all.

**Size** L. **Waits for** S7-01, X-09. **Findings** PAY-01, PAY-02, PAY-04.

**Files**

- `apps/server/src/modules/commerce/`: `plans.ts`, `payments.ts`, `campaigns.ts`
- `apps/server/src/clock/`: `refunds.ts`
- `apps/server/src/`: `http.ts`, `+payment-company.ts`
- `apps/web/app/[lang]/account/sections/`: `payments.tsx`
- `apps/server/test/commerce/`: `+payments.test.ts`

**Steps**

- One adapter: payment page, signed message on the raw bytes, state, refund and daily comparison.
- A plan starts when it is paid. A refused advert and a broken promise are paid back without a request. Cancel in as many steps as buying.
- Invoices with tax and numbers without gaps.
- What can be bought never changes the order of results or the checks. A test proves it.

**Test:** Paid twice, message lost, message late, refund refused, comparison with one difference.

**Done:** One month of test money with no unexplained difference.

**Way back:** The switch for fees. Refunds still work when it is off.

#### S7-03 Calls to ordinary phones

**Goal:** People without the site open can be called without showing a number.

**Size** M. **Waits for** S7-01, X-08. **Findings** EXT-02.

**Files**

- `apps/server/src/modules/conversations/`: `calls.ts`
- `apps/server/src/`: `+phone-calls.ts`
- `apps/web/app/[lang]/account/sections/`: `call.tsx`
- `apps/server/test/`: `+phone-calls.test.ts`

**Steps**

- The same permission, quiet hours and block as other calls. A number that ends after the call. No recording without a notice to both.

**Test:** A block during the call. The supplier is down.

**Done:** No answer of the API holds a phone number.

**Way back:** The feature switch.

#### S7-04 Land records from a source

**Goal:** The land facts come from the official record where that is allowed.

**Size** M. **Waits for** S7-01, X-13. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/commerce/`: `land-record.ts`
- `apps/server/src/`: `+land-record-supplier.ts`
- `apps/web/app/[lang]/property/[id]/`: `land.tsx`
- `apps/server/test/`: `+land-record.test.ts`

**Steps**

- Ask by khasra or ULPIN, show source, date and certified or not, and compare with the listing. A difference goes to a reviewer.
- Names of owners are never public.

**Test:** No record, two records, an old record.

**Done:** Each fact shows its source and date.

**Way back:** Records typed by staff, as before.

#### S7-05 Adverts that count honestly

**Goal:** An advertiser pays for real people, and a buyer always sees that it is an advert.

**Size** M. **Waits for** S7-02. **Findings** PAY-03.

**Files**

- `apps/server/src/modules/commerce/`: `campaigns.ts`, `features.ts`
- `apps/server/src/modules/search/`: `routes.ts`
- `apps/server/src/`: `+advert-views.ts`
- `apps/server/test/commerce/`: `+campaigns.test.ts`

**Steps**

- Count when it is seen, once a day for each visitor, without robots. A limit for the day. All filters of the search apply.
- Look at the registration each day. Show the advertiser and why this advert is here.

**Test:** 10,000 loads by one robot. A registration that ends today.

**Done:** Results without adverts are the same with and without them.

**Way back:** The switch for adverts.

#### S7-06 Rent papers and shared living

**Goal:** Tenants find a room and get a correct agreement.

**Size** L. **Waits for** S7-02, X-04. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `rent-papers.ts`, `shared-living.ts`
- `apps/web/app/[lang]/list/`: `list-form.tsx`
- `apps/web/app/[lang]/account/sections/`: `+rent-papers.tsx`
- `apps/server/test/`: `+rent-papers.test.ts`

**Steps**

- Drafts from texts that the lawyer approved for each state, with receipts. Stamp and signature through a licensed supplier.
- Rooms, beds, food, house rules and deposit. House rules pass the list of unfair preferences.

**Test:** Each state text with its version. A rule that is not allowed.

**Done:** No draft for a state without an approved text.

**Way back:** The feature switch, one for each state.

#### S7-07 Registered prices and price history

**Goal:** Buyers can compare asking prices with real sales.

**Size** M. **Waits for** S7-01, X-13. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `insights.ts`
- `apps/server/src/clock/`: `prices.ts`
- `apps/web/app/[lang]/prices/`: `page.tsx`
- `apps/web/app/[lang]/locality/[id]/`: `page.tsx`
- `apps/server/src/`: `+registered-prices.ts`
- `apps/server/test/`: `+registered-prices.test.ts`

**Steps**

- Only from an official or licensed source, with its date and the number of sales. Always apart from asking prices.
- At least ten sales for a figure, so nobody can find one sale of one person.

**Test:** Nine sales. A correction in the source.

**Done:** No page mixes both kinds of price.

**Way back:** The feature switch.

#### S7-08 Three-dimensional scans

**Goal:** A room can be seen from every side on a normal phone.

**Size** M. **Waits for** S7-01. **Findings** none, preparation.

**Files**

- `apps/web/components/`: `panorama.tsx`, `+scan-viewer.tsx`, `gallery.tsx`
- `apps/server/src/`: `media-formats.ts`
- `apps/server/test/media/`: `+scan.test.ts`

**Steps**

- Accept the common format up to 100 MB, load it in steps, and show a picture first. The viewer loads only after a tap.

**Test:** A phone with 3 GB of memory. A broken file.

**Done:** The property page is not larger for people who do not open it.

**Way back:** The feature switch.

#### S7-09 The next state

**Goal:** The second state opens by the book, and the book is corrected.

**Size** L. **Waits for** S7-01, X-04, X-05, X-07, X-11, X-14. **Findings** none, preparation.

**Files**

- `docs/`: `+27-new-state.md`
- `apps/web/components/`: `map.tsx`
- `apps/web/lib/`: `map-supplier.ts`
- `apps/server/src/`: `seed.ts`

**Steps**

- Rules, places, land units (bigha, guntha, kattha, cent), language, reviewers, first 100 listings and local partners.
- Extend the picture test of the map to the borders of that state (MAP-01).

**Test:** The journeys of S3-18 with the rules of that state.

**Done:** Opened without a code change except the map.

**Way back:** Close the state.

#### S7-10 Room for ten million properties

**Goal:** Growth does not need a new design.

**Size** L. **Waits for** S7-02, S7-03, S7-04, S7-05, S7-06, S7-07. **Findings** none, preparation.

**Files**

- `apps/server/src/`: `db.ts`, `search-row.ts`
- `database/`: `+014_parts.sql`
- `load/`: `+ten-million.ts`
- `docs/`: `18-speed.md`

**Steps**

- Read copies for public pages, with a rule for reading one's own change. Large tables of messages, notices and audit split by month.
- Compare a search engine of its own with PostgreSQL by the numbers of S4-11, and move only if a target is missed.

**Test:** The load test with ten million properties.

**Done:** The targets of section 3.8 hold.

**Way back:** Read from the main database again by a setting.

#### S7-11 Interface for partners

**Goal:** Offices and builders connect their own systems.

**Size** L. **Waits for** S7-01. **Findings** none, preparation.

**Files**

- `apps/server/src/modules/`: `partners.ts`
- `apps/server/src/`: `+partner-events.ts`
- `apps/web/app/[lang]/account/sections/`: `+partners.tsx`
- `docs/`: `+28-partner-interface.md`
- `apps/server/test/`: `+partners.test.ts`

**Steps**

- Keys with rights and an end date, limits for each key, listings in and leads out, signed events that are sent again after a failure.
- The same checks and the same consent as on the site. A key never reads other offices.
- Sign-in through the office's own system for teams.

**Test:** A stolen key that was ended. An event that fails for a day.

**Done:** The description is made from the same types as the code.

**Way back:** End all keys by one switch.

#### S7-12 Numbers for decisions

**Goal:** The owner sees how the market works without looking at people.

**Size** M. **Waits for** S7-01. **Findings** none, preparation.

**Files**

- `apps/server/src/`: `+reporting.ts`
- `apps/web/app/[lang]/staff/`: `+numbers.tsx`, `admin.tsx`
- `apps/server/test/`: `+reporting.test.ts`

**Steps**

- A separate reporting copy with counts only, no names, contacts, texts or exact places.
- Listings, time to publish, contact to answer, answer to visit, reports, refunds and cost for each check, by city and type.

**Test:** No figure for fewer than ten people.

**Done:** Each number has one written meaning.

**Way back:** Remove the copy.

## 7. Register of findings

Each finding is open until a named test proves it closed. Line numbers are those of commit `6f4d437`, before the split in stage 1. "From" uses the codes of section 2.1.

### Staff and administration

**ADM-01. The first administrator cannot appoint anyone** (Critical)  
manage admin works only while no administrator exists, and every role needs approval by a second administrator. In production nobody can ever become a reviewer. Demo data hides it.  
Repair: Let the server command appoint administrators until two exist, then refuse. Test from an empty database to a working reviewer.  
Where: `apps/server/src/manage.ts:68-95`, `apps/server/src/modules/staff.ts:608-616`, `apps/server/src/modules/staff.ts:618-633`  
Tasks: S2-01, S5-02. From: RC C1, R06 F-02.

**ADM-02. Staff roles cannot be taken away** (High)  
No code deletes from account_role, so a person who leaves keeps access to identity papers.  
Repair: Revoke route with audit, immediate end of sessions, and a rule that two administrators must remain.  
Where: `apps/server/src/modules/staff.ts:608-616`  
Tasks: S2-01, S3-08. From: RC H7.

**ADM-03. A lost passkey locks staff out for good** (High)  
Staff with a passkey need that passkey to add another. There is no recovery path.  
Repair: Require two passkeys for staff. Add a two-person reset and a server command.  
Where: `apps/server/src/modules/passkeys.ts:50-58`, `apps/server/src/http.ts:141-155`  
Tasks: S2-01, S3-08. From: RC H8.

**ADM-04. Any reviewer can open any private chat** (Critical)  
The route checks that the complaint number exists, not that it concerns that chat. A reviewer can file a complaint and use its number.  
Repair: Require the complaint's own conversation or a legal order for that chat, in the same transaction and as a database rule.  
Where: `apps/server/src/modules/staff.ts:1048-1084`, `database/003_access.sql:146-152`, `database/005_complaint_chat.sql:1-2`  
Tasks: S2-03. From: RC M6, R01 F-03, R02 H2, R05 B-01, R06 F-13.

**ADM-05. Any reviewer can open any private paper with a typed reason** (High)  
No case is needed for documents, and queues show document ids.  
Repair: Tie each opening to a waiting check, a complaint or an order. Shorten the time and alert on bursts.  
Where: `apps/server/src/modules/staff.ts:1048-1065`, `apps/server/src/modules/media.ts:312-353`  
Tasks: S2-03. From: R04 M-3, R05 B-01, R09 F-10.

**ADM-06. Restrict account does nothing** (High)  
The status is accepted everywhere like an active account. The documented automatic restriction after repeated payment requests does not exist.  
Repair: Define what restriction blocks, enforce it in one place, and restrict automatically after repeated warnings with a notice and an appeal.  
Where: `apps/server/src/modules/staff.ts:587-606`, `apps/server/src/http.ts:126`, `apps/server/src/modules/live-socket.ts:91`, `apps/server/src/senders.ts:46`  
Tasks: S1-13, S2-02, S2-24. From: RC H1, R01 F-09, R02 H3, R04 L-2, R05 B-05, R06 F-11, R08 M1, R10 H8.

**ADM-07. One reviewer can undo a two-person ban** (Medium)  
Restore, and even Restrict, change a banned account at once.  
Repair: Lifting a ban needs a second person too.  
Where: `apps/server/src/modules/staff.ts:587-606`  
Tasks: S2-02, S3-08. From: RC M9, R03 L-01, R08 M20.

**ADM-08. Reports about a property give staff no way to act** (High)  
The main report link names the property. The remove button appears only for reports about an offer, and staff have no page to find an offer.  
Repair: A staff page for one property with sellers, files, reports, history and every action, linked from each queue.  
Where: `apps/web/app/[lang]/staff/console.tsx:710-786`, `apps/web/app/[lang]/property/[id]/page.tsx:347`  
Tasks: S2-05, S3-07, S3-10. From: RC H5.

**ADM-09. One photo or one review cannot be taken down** (High)  
Removing a photo needs a legal order. hidden_reason on reviews is read in three places and never written. A review cannot be reported.  
Repair: Staff actions to hide a file or a review with reason, notice and appeal. Add review as a report subject.  
Where: `apps/server/src/modules/duties.ts:151-162`, `apps/server/src/modules/conversations.ts:773-789`, `apps/server/src/modules/trust.ts:60`, `database/002_full_product.sql:133-145`  
Tasks: S2-05, S2-25, S2-28, S3-07. From: RC H10, R01 F-27, R06 F-31.

**ADM-10. A paper can be swapped while it is being reviewed** (Medium)  
The waiting row takes a new file, and the decision does not say which file was seen.  
Repair: Send the document id with the decision and refuse if it changed.  
Where: `apps/server/src/modules/media.ts:384-398`, `apps/server/src/modules/staff.ts:700-731`  
Tasks: S2-04, S2-31, S3-07. From: RC M7.

**ADM-11. A passed check cannot be cancelled later** (Medium)  
Only waiting cases can be decided, so a forgery found later stays passed.  
Repair: A revoke action that re-checks every offer of that person.  
Where: `apps/server/src/modules/staff.ts:700-770`  
Tasks: S2-04, S3-07. From: RC M8.

**ADM-12. Queues stop at 50, have no claim, and counting loads every row** (Medium)  
Two reviewers can work on one case. Each count runs 13 to 15 heavy queries.  
Repair: Pages, claim with a time limit, and one count query.  
Where: `apps/server/src/modules/staff.ts:383-402`  
Tasks: S2-06, S3-07. From: RC L9, R09 F-36, R10 M10.

**ADM-13. Some staff reads leave no audit row, and support sees the People tool** (Low)  
Views of payments, incidents, orders and queues are not recorded.  
Repair: Audit private reads and show tools by role.  
Where: `apps/server/src/modules/duties.ts:66-87`, `apps/server/src/modules/staff.ts:383-402`  
Tasks: S2-03, S2-06. From: R01 F-47.

**ADM-14. An approved ban leaves no record of its effect and sends no notice** (Low)  
Only approval.approved is written.  
Repair: Write account.suspend and one offer.remove per offer, and tell the person.  
Where: `apps/server/src/modules/staff.ts:651-696`  
Tasks: S2-02. From: R03 L-11.

**ADM-15. Places cannot be added without a code release** (High)  
Localities and landmarks come only from the seed. Opening a state gives it no places, and sellers outside the seeded circles cannot list.  
Repair: Audited import with a check step. A state can open only when its places are loaded.  
Where: `apps/server/src/seed.ts:11-60`, `apps/server/src/modules/staff.ts:1102-1152`, `apps/server/src/matching.ts:230-255`  
Tasks: S2-08, S3-08. From: R06 F-14, R08 H4, R09 F-15.

**ADM-16. Part of a staff id is shown to the public** (Low)  
Eight characters of the id appear beside a site visit.  
Repair: Show the date only.  
Where: `apps/server/src/modules/properties.ts:47-50`  
Tasks: S2-22. From: R09 F-29.

**ADM-17. A typed removal reason is shown raw** (Low)  
Hindi sellers read an English note.  
Repair: Reason codes in both languages, with the note marked as a staff note.  
Where: `apps/web/app/[lang]/account/sections/offer.tsx:587-637`  
Tasks: S3-01. From: R09 F-30.

**ADM-18. Reviewers see an Approve button for role requests they may not approve** (Low)  
The server refuses with NOT_ALLOWED.  
Repair: Show the button only to administrators.  
Where: `apps/web/app/[lang]/staff/console.tsx:625-651`, `apps/server/src/modules/staff.ts:632`  
Tasks: S3-07. From: R06 F-38.

**ADM-19. State rules are typed as raw JSON, and one administrator can open a state** (Low)  
Two saves at once can also fail with error 500.  
Repair: A form with named fields, a second approval to open a state, and a clean version conflict.  
Where: `apps/web/app/[lang]/staff/admin.tsx:25-165`, `apps/server/src/modules/staff.ts:1113-1151`  
Tasks: S2-08, S3-08. From: R04 F-33.

**ADM-20. Identity checks never expire in practice** (Medium)  
The console hides the end date for identity, so the check stays valid for ever.  
Repair: A default validity from settings that the reviewer can shorten.  
Where: `apps/web/app/[lang]/staff/console.tsx:375`, `apps/server/src/modules/staff.ts:700-731`  
Tasks: S2-04, S3-07. From: R04 M-4.

### Accounts and sign-in

**ACC-01. Sign-in by mobile number is off in the shipped settings** (High)  
The example file sets SMS_PROVIDER=off, so the site opens with email only. Every rival signs in by phone.  
Repair: Needs a registered sender (X-02). The start-up check must say plainly which sign-in ways are open.  
Where: `deploy/site.env.example:23`, `apps/server/src/env.ts:59`  
Tasks: S2-15, S3-15. From: R10 H3, PV C1, PV H4.

**ACC-02. No second contact and no way to change one** (High)  
An account holds one phone or one email. A lost number means a lost account, and a second sign-up makes a second account.  
Repair: Add, confirm and change contacts with a code to the new one and a notice to the old one.  
Where: `apps/server/src/modules/identity.ts:144-287`, `database/001_core.sql:29-42`  
Tasks: S2-20, S3-02. From: R05 B-06, R06 F-28, R08 M16.

**ACC-03. Anyone can block a person's sign-in, and shared addresses are locked out** (High)  
Five requests an hour per number count whoever asks. One address gets 30 codes an hour, though Indian mobile networks share addresses. No daily SMS limit.  
Repair: Limit by number and requester together, add a challenge, raise the address limit, and set a daily spending stop.  
Where: `apps/server/src/modules/identity.ts:119-174`, `apps/server/src/modules/trust.ts:66`  
Tasks: S2-19. From: RC M1, R10 H2.

**ACC-04. A missing NODE_ENV exposes every sign-in code** (High)  
It defaults to development, which skips all safety checks and opens /v1/dev/last-text.  
Repair: No default. The development inbox needs its own explicit switch.  
Where: `apps/server/src/env.ts:26`, `apps/server/src/modules/identity.ts:107-112`  
Tasks: S0-05, S2-19. From: RC M2, R10 L6.

**ACC-05. Sensitive changes need no fresh check** (Medium)  
Adding a passkey, changing the nominee or deleting the account needs only the 30-day session.  
Repair: A code or passkey used in the last five minutes.  
Where: `apps/server/src/modules/passkeys.ts:49-86`, `apps/server/src/modules/identity.ts:448-583`  
Tasks: S1-13, S2-01, S2-19, S3-02. From: R05 B-16.

**ACC-06. Deletion is immediate and cannot be undone** (Medium)  
One stolen session or one wrong tap closes all listings.  
Repair: Fresh check, hide at once, seven days to cancel, then delete.  
Where: `apps/server/src/modules/identity.ts:538-583`  
Tasks: S2-21, S3-02. From: R09 F-11.

**ACC-07. An empty profile change probably gives error 500 (suspected)** (Low)  
The update has no columns.  
Repair: Refuse an empty change.  
Where: `apps/server/src/modules/identity.ts:268-287`  
Tasks: S2-20. From: RC L3, R04 L-6.

**ACC-08. Blocking an unknown account gives error 500** (Low)  
The foreign key fails.  
Repair: Answer NOT_FOUND.  
Where: `apps/server/src/modules/identity.ts:585-596`  
Tasks: S2-23. From: R09 F-22.

**ACC-09. Registering the same passkey twice gives error 500** (Low)  
Challenges can also be made without limit.  
Repair: Handle the conflict and add a limit.  
Where: `apps/server/src/modules/passkeys.ts:102-112`  
Tasks: S2-01. From: R09 F-23.

**ACC-10. Saving the profile changes the language of notices** (Low)  
The page language is sent silently.  
Repair: A separate choice for the language of notices.  
Where: `apps/web/app/[lang]/account/sections/settings.tsx:45-49`  
Tasks: S2-20, S3-02. From: R08 L11.

**ACC-11. Sign-out may leave the session cookie in the browser** (Low)  
The clearing cookie lacks Secure, which a __Host- cookie needs. The server session is ended, so there is no access.  
Repair: Clear with the same attributes as when it was set.  
Where: `apps/server/src/modules/identity.ts:100-102`  
Tasks: S2-19. From: R04 L-1, R06 F-32, PF 22.

**ACC-12. A sixth code attempt at the same moment gives error 500** (Low)  
The database rule fires before the check.  
Repair: Answer with the normal refusal.  
Where: `apps/server/src/modules/identity.ts:159-174`  
Tasks: S2-19. From: R04 F-29.

**ACC-13. Age is only a tick box** (Medium)  
An under-18 person can declare otherwise.  
Repair: Keep the declaration, add a reporting path and closing of child accounts. The lawyer decides whether more is needed.  
Where: `apps/server/src/modules/identity.ts:176-198`  
Tasks: S2-19, S3-15. From: PV M5.

### Privacy and data

**PRV-01. Aadhaar cards can be uploaded and kept, though the policy says the number is never stored** (Critical)  
Any government card is accepted, encrypted and kept for a year. Nothing detects or masks the number.  
Repair: Decided (D-06): accept only a masked Aadhaar card or another card. Detect the full 12-digit number with its checksum, refuse and delete that file, cover the QR code, and give staff a delete button.  
Where: `apps/server/src/processing.ts:159-199`, `apps/server/src/modules/media.ts:128-143`, `apps/web/app/[lang]/account/sections/offer.tsx:127-130`, `docs/04-architecture.md:262`  
Tasks: S2-30, S2-31, S3-01. From: R01 F-01, R04 M-10.

**PRV-02. Deleting an account leaves the property page, the exact pin and all photos public** (Critical)  
The page stays public once any offer was published. Files stay in the public folder and seller descriptions stay in the database. A removed listing has the same problem.  
Repair: Hide address, pin and files when no approved offer remains, delete files after the agreed period, and test the old addresses.  
Where: `apps/server/src/modules/identity.ts:556-578`, `apps/server/src/modules/properties.ts:101-108`, `apps/server/src/clock.ts:421-493`, `apps/server/src/modules/media.ts:69-78`  
Tasks: S2-18, S2-21, S2-22. From: RC M28, R01 F-02, R02 H4, R04 M-16, R04 L-5, R05 B-15, R05 B-23, R06 F-08, R07 B-21.

**PRV-03. Most data with a promised end date is never deleted** (High)  
Visits, calls, recording rows, checks, notices, saved items, corrections, signals and payment notices have no deletion job.  
Repair: One retention table in code that names every table, its period and its holds, with a test that fails for a table not listed.  
Where: `apps/server/src/clock.ts:421-565`, `docs/04-architecture.md:316-332`, `docs/09-privacy-security.md:7-27`  
Tasks: S2-18. From: R01 F-13, R02 M4, R08 H5, R09 F-25, R10 M15.

**PRV-04. The data download is incomplete** (High)  
Received messages, replies, papers and authority records are missing, and lists stop at 10,000 rows without a word.  
Repair: All messages in the person's chats, replies, files and checks, with a note on anything left out.  
Where: `apps/server/src/modules/identity.ts:315-432`  
Tasks: S2-21, S3-02. From: R01 F-12, R04 F-25, R06 F-42, R07 B-27, R08 M11, R09 F-17, R10 H6.

**PRV-05. The right to correct data leads nowhere** (Medium)  
The request kind exists, but no screen sends it and support can close it without doing anything.  
Repair: A correction form, a staff action that applies it, and a required result.  
Where: `apps/server/src/modules/identity.ts:538-583`, `apps/server/src/modules/staff.ts:1029-1045`, `apps/web/app/[lang]/account/sections/settings.tsx:502-549`  
Tasks: S2-21, S3-02, S3-08. From: R01 F-12, R02 M11.

**PRV-06. Alerts are sent while the screen shows consent as off** (High)  
The worker treats a missing answer as yes, and the page shows no.  
Repair: Ask when a search is saved and record it. A missing answer means no.  
Where: `apps/server/src/clock.ts:296-298`, `apps/server/src/modules/identity.ts:289-313`  
Tasks: S2-17, S2-21, S3-02. From: RC M30, R01 F-29, R02 M2, R04 M-1, R06 F-17, R07 B-03, R08 M3.

**PRV-07. Consent is recorded only at sign-up and for a draft notice** (Medium)  
Existing people never see a new notice, and the stored version is 2026-12-draft.  
Repair: Ask again when the notice changes and record version and language.  
Where: `apps/server/src/modules/identity.ts:34`, `apps/server/src/modules/identity.ts:176-213`  
Tasks: S2-19, S2-21, S3-15. From: R01 F-29, R03 H-02.

**PRV-08. The exact pin of every home is public** (High)  
Anyone can read the coordinates of an occupied house without an account.  
Repair: Decided (D-02): the pin stays exact. The seller agrees before sending, the pin disappears with the last approved offer, the flat number is never shown, and limits stop the collecting of many pins.  
Where: `apps/server/src/modules/properties.ts:70-97`, `apps/web/app/[lang]/property/[id]/page.tsx:246-264`  
Tasks: S2-12, S2-22, S3-09, S3-10. From: R05 B-03, R08 M5.

**PRV-09. Flat numbers can appear in the public address** (Medium)  
Only words such as flat or shop followed by a number are caught. 301, ABC Tower passes.  
Repair: Separate address fields, and compare the text with the private unit number.  
Where: `apps/server/src/matching.ts:83-88`, `apps/server/src/matching.ts:282`  
Tasks: S2-12, S3-09. From: R01 F-17.

**PRV-10. Drafts and unapproved listings reveal their address and pin** (High)  
The match check returns them to any signed-in person. The saved list then returns the full card of any property id.  
Repair: Return details only for properties already public. For others say only that a likely match exists. Check for publication when saving.  
Where: `apps/server/src/modules/offers.ts:181-197`, `apps/server/src/matching.ts:171-228`, `apps/server/src/modules/search.ts:239-287`  
Tasks: S2-12, S2-22, S3-10. From: R04 H-1, R05 B-02, R06 F-05.

**PRV-11. Distances, history and land records answer for unpublished properties** (Low)  
Three routes skip the publication check.  
Repair: Use one shared visibility check for all property routes.  
Where: `apps/server/src/modules/properties.ts:211-289`  
Tasks: S2-22. From: R03 L-03, R10 L7, PF 20.

**PRV-12. Typed private data stays in a shared browser** (Medium)  
Addresses, khasra and flat numbers, chat drafts and report texts remain after sign-out.  
Repair: Keep drafts by account, clear at sign-out, expire after seven days and leave out identity numbers.  
Where: `apps/web/components/use.ts:50-76`, `apps/web/app/[lang]/list/list-form.tsx:79`, `apps/web/app/[lang]/account/sections/chat.tsx:32-33`, `apps/web/app/[lang]/report/forms.tsx:22`  
Tasks: S3-09. From: R05 D4, R06 F-22, R07 B-25, PI 6, PI 21.

**PRV-13. Sellers are told papers are deleted after the check** (Medium)  
They are kept for 365 days or longer.  
Repair: State the real period.  
Where: `apps/web/app/[lang]/account/sections/offer.tsx`, `apps/server/src/settings.ts:21`  
Tasks: S3-01. From: RC M29.

**PRV-14. Chat papers never sent, and abandoned uploads, are kept for ever** (Medium)  
They have no end date, and the raw copy in the incoming folder is not removed.  
Repair: Seven days for anything not attached or not finished, including the raw file.  
Where: `apps/server/src/clock.ts:433-465`  
Tasks: S2-18. From: R02 L6, R03 L-07, R07 B-15.

**PRV-15. Removed photos stay in caches for a year** (Medium)  
Files are sent as immutable for one year.  
Repair: One day at the browser, longer at the edge with a purge on removal.  
Where: `apps/server/src/modules/media.ts:69-79`  
Tasks: S2-31, S4-08. From: R01 F-48, R07 B-16.

**PRV-16. Row rules cover only some private tables** (Medium)  
Saved items, notices, checks, complaints, payments and others rely on each query having the right condition. No leak was found.  
Repair: Row rules on every table that belongs to one person, tested with another account.  
Where: `database/003_access.sql:159-191`, `database/008_launch_readiness.sql`  
Tasks: S4-05. From: R09 F-20.

**PRV-17. Phone numbers typed in chat are shown to the other person** (Low)  
It is a warning only. This is acceptable, but the promise must not say more.  
Repair: Owner decision D-13. Keep the warning and correct the wording.  
Where: `apps/server/src/words.ts:24-38`, `apps/web/app/[lang]/account/sections/chat.tsx:199-210`  
Tasks: S2-11, S3-04, S3-17. From: R01 F-42.

**PRV-18. A restore can bring back deleted people** (Medium)  
The list of deletions looks back only two days, so a longer worker stop leaves gaps.  
Repair: Write every deletion once, whenever it happened, with a marker of the last one written.  
Where: `apps/server/src/clock.ts:178-190`  
Tasks: S2-18. From: R07 D5.

**PRV-19. Some privileged database functions can be run by any role** (Low)  
shared_visit, staff_may_open and others are not closed to PUBLIC. No misuse was found.  
Repair: Revoke from PUBLIC and grant by role.  
Where: `database/004_application.sql:170`, `database/008_launch_readiness.sql:215-222`  
Tasks: S1-11, S4-05. From: R03 L-13, R05 D5.

**PRV-20. No list of suppliers with purpose and place of processing** (Medium)  
The privacy notice points to an empty link.  
Repair: A supplier register, one row for each, before any real data is sent.  
Where: `docs/legal/privacy-notice.md:34`, `docs/09-privacy-security.md:79`  
Tasks: S5-06. From: PV H11.

**PRV-21. Changes of PIN code are missing from the property history** (Low)  
The trigger compares address, pin and area but not the PIN code or the boundary.  
Repair: Add both to the trigger.  
Where: `database/003_access.sql:54-61`  
Tasks: S1-11. From: R04 N2.

### Listings, checks and matching

**LST-01. Land needs a live video check that the product cannot hold** (Critical)  
The seller proposes a time and the reviewer ticks four boxes. There is no call, link or accepted time, and a passed check never expires.  
Repair: Decided (D-07): a video call between staff and seller on the existing call code, then a staff visit, both with accepted times, reminders and a yearly end date. The state rule set decides which of the two are needed.  
Where: `apps/server/src/publishing.ts:162-175`, `apps/server/src/modules/offers.ts:635-676`, `apps/server/src/modules/staff.ts:924-975`, `apps/web/app/[lang]/account/sections/offer.tsx:534-586`  
Tasks: S2-09, S2-27, S3-01. From: RC C2, R08 M15, R09 F-16, PV M10.

**LST-02. A cleared price is saved during checking and jams the approval** (High)  
The last check then breaks a database rule and staff get error 500 every time. On a live offer the seller gets error 500. Unreadable amounts are sent as empty.  
Repair: Refuse incomplete terms after draft, name the field, and stop saving while a field is invalid.  
Where: `apps/server/src/modules/offers.ts:303-336`, `database/001_core.sql:190-197`, `apps/web/app/[lang]/account/sections/offer.tsx:254-313`  
Tasks: S2-09, S2-10, S3-01. From: RC H2, R01 F-24, R04 F-16, R05 B-24.

**LST-03. An unreviewed ownership claim freezes another person's listing** (High)  
A waiting paper is enough. New buyers cannot contact any seller until staff act. Two claims at the same moment may also miss each other.  
Repair: Freeze only after the claim has passed review. Until then show it to staff only, limit claims, and test two at once.  
Where: `apps/server/src/publishing.ts:209-235`, `apps/server/src/publishing.ts:259-287`  
Tasks: S2-09. From: RC H3, R03 H-04, R06 F-12, R09 F-03.

**LST-04. A staff decision on a check lasts for ever** (High)  
Later photos, a moved pin or a new dispute do not reopen it. A seller can delete every photo or add stolen ones and stay live.  
Repair: Store what the decision was based on. If that changes, the decision no longer counts.  
Where: `apps/server/src/publishing.ts:289-293`, `apps/server/src/publishing.ts:297-306`, `apps/server/src/modules/offers.ts:317-324`  
Tasks: S2-09. From: RC H9, R02 H5, R03 H-04, R04 H-2, R06 F-04, R07 B-05.

**LST-05. An expired check cannot be renewed on the site** (High)  
The worker hides the listings, but the page still says passed and shows no upload.  
Repair: The server says expired, and the page offers a new upload 30 days before the end.  
Where: `apps/web/app/[lang]/account/sections/offer.tsx:404-439`, `apps/web/app/[lang]/account/sections/settings.tsx:105-144`, `apps/server/src/modules/identity.ts:250-265`  
Tasks: S2-20, S3-01, S3-02. From: R01 F-04, R06 F-06, R07 B-01.

**LST-06. A new seller cannot send the listing after uploading an identity card** (High)  
The page refreshes the person, not the offer, so the button stays off until a reload.  
Repair: Refresh both. Add a test for a brand-new seller.  
Where: `apps/web/app/[lang]/account/sections/offer.tsx:122-143`  
Tasks: S3-01. From: R01 F-08.

**LST-07. The same flat can be listed twice without review** (High)  
With and without a tower the keys differ, and the comparison treats a missing part as different.  
Repair: A missing part means unknown, which goes to review. The same for khasra with and without a plot number.  
Where: `apps/server/src/matching.ts:131-133`, `apps/server/src/matching.ts:152-158`, `apps/server/src/matching.ts:216-225`  
Tasks: S2-12. From: RC H11.

**LST-08. A wrong match traps the person listing** (High)  
Back and Continue disappear. The only button adds the offer to someone else's property.  
Repair: Keep the buttons, add Change my details, and clear the match when a field changes.  
Where: `apps/web/app/[lang]/list/list-form.tsx:492-548`  
Tasks: S3-09. From: RC H12.

**LST-09. The pin can stay at the centre of the locality, and nothing compares it with the address** (High)  
The home page says the pin matches the typed address. The code only measures how far the pin lies outside the circle of the locality. District and PIN code are not checked.  
Repair: Require the person to place the pin, compare district and PIN code, and state exactly what is checked. Address lookup comes with a map supplier.  
Where: `apps/web/app/[lang]/list/list-form.tsx:247`, `apps/server/src/matching.ts:240-250`, `apps/server/src/publishing.ts:116-123`, `apps/web/lib/copy.ts:53`  
Tasks: S2-09, S2-12, S3-09, S3-17. From: RC M23, R01 F-06, R02 M5, R04 M-6, R06 F-01, R07 B-22, R08 M4.

**LST-10. The paper does not have to fit the seller's role** (High)  
A broker may upload any deed as title. A yes from someone who proved nothing enters the same queue with a small note.  
Repair: Allowed kinds follow the role. A yes from an unproven owner needs a passed title first.  
Where: `apps/server/src/publishing.ts:101-114`, `apps/server/src/modules/offers.ts:447-488`, `apps/server/src/modules/offers.ts:586-597`  
Tasks: S2-04, S2-09, S2-13, S3-01. From: R04 M-5, R07 B-20, R08 M2.

**LST-11. A broker's sale is never confirmed by the owner** (High)  
Only other sellers are told. If the broker is the only seller, nobody confirms.  
Repair: A waiting sale that the consenting owner confirms or denies.  
Where: `apps/server/src/modules/offers.ts:389-423`  
Tasks: S2-10. From: R01 F-11.

**LST-12. A builder passes with either one of two required proofs** (Medium)  
The check reads one row, and no screen offers the project registration.  
Repair: Each needed proof must be valid on its own. Add the missing upload.  
Where: `apps/server/src/publishing.ts:33-45`, `apps/server/src/publishing.ts:99`  
Tasks: S2-09, S3-01. From: R08 M8, RC M26.

**LST-13. Listings with only edited photos wait for ever** (Medium)  
Edited photos are not counted, and no queue shows the case.  
Repair: Say that one unedited photo is needed. For projects send it to a reviewer.  
Where: `apps/server/src/publishing.ts:139-150`, `apps/server/src/settings.ts:8`  
Tasks: S2-09, S3-05. From: R03 M-01.

**LST-14. Approved corrections skip every check** (Medium)  
The new pin, area and boundary are saved without validation. Other sellers are not told and offers are not checked again.  
Repair: Validate as on submission, rebuild keys, check every offer and tell all sellers.  
Where: `apps/server/src/modules/staff.ts:876-922`, `apps/web/app/[lang]/account/sections/offer-extras.tsx:73-91`  
Tasks: S2-07, S3-01. From: RC M17, R03 M-06, R06 F-10, R07 B-18, R08 M7.

**LST-15. The first entry can spoil a property for the real owner** (Medium)  
The first unproven person's address, pin and area become the shared record. Later sellers' data is dropped without a word.  
Repair: Keep each seller's submitted facts, show differences, and let the first proven seller's facts win.  
Where: `apps/server/src/matching.ts:253-307`  
Tasks: S2-12. From: RC M5, R05 B-17.

**LST-16. The small-plots rule can be avoided** (Medium)  
Khasra text is compared letter by letter, and the first four plots stay live. The home page says both plots are held on an overlap, but only the new one is.  
Repair: Compare normal forms, hold the whole group for review, and correct the text.  
Where: `apps/server/src/publishing.ts:193-206`, `apps/web/lib/copy.ts:78`  
Tasks: S2-09, S3-17. From: R02 L5, R08 M19, R06 F-15.

**LST-17. Merging leaves cases, bookmarks and pages in a wrong state** (Medium)  
Waiting matches that point to the merged record can never be decided. Leftover saved rows show a dead card. Undo forgets a freeze, sends no live update, and browsers remember a permanent redirect.  
Repair: Move every reference to the survivor, restore the old state, announce it, and use a temporary redirect.  
Where: `apps/server/src/merging.ts:16-23`, `apps/server/src/merging.ts:64-76`, `apps/server/src/merging.ts:93-139`, `apps/web/app/[lang]/property/[id]/page.tsx:51`  
Tasks: S2-14, S3-10. From: RC M19, RC L7, R02 L4, R08 L5.

**LST-18. A dispute decided against a seller leaves that offer public** (Low)  
Dispute is left out of the blocking checks.  
Repair: A failed dispute removes the offer with a reason and an appeal.  
Where: `apps/server/src/publishing.ts:313`  
Tasks: S2-09. From: RC L11.

**LST-19. Most caste and region wording passes unseen** (High)  
The list has about a dozen groups. Rajput family only is published without a person reading it.  
Repair: A wider list in English, Hindi and mixed spelling, tested on held-out examples, with each new account's first text read by staff.  
Where: `apps/server/src/words.ts:6-11`  
Tasks: S2-11. From: R09 F-04.

**LST-20. Public text other than the description is not checked** (Medium)  
Names, photo labels, building names, reviews and replies can hold phone numbers or abuse. Numbers written as words also pass.  
Repair: One check for all public text, including digits written as words.  
Where: `apps/server/src/publishing.ts:152`, `apps/server/src/modules/identity.ts:268-287`, `apps/server/src/modules/conversations.ts:669-733`  
Tasks: S2-09, S2-11, S2-20, S2-25. From: RC M4, R04 L-8, R05 B-19, R09 F-34.

**LST-21. Badges from other work appear beside an offer** (Medium)  
All checks of the account are shown, such as a project registration beside a house.  
Repair: Show only checks that belong to this role and property.  
Where: `apps/server/src/modules/properties.ts:33-58`, `apps/server/src/modules/conversations.ts:763-772`  
Tasks: S2-22, S2-25, S3-10. From: R01 F-15.

**LST-22. The full cost of buying leaves out brokerage** (Medium)  
Only stamp duty and registration are added.  
Repair: Add brokerage and other charges, with a line for each.  
Where: `apps/web/app/[lang]/property/[id]/page.tsx:375-466`  
Tasks: S3-10. From: R01 F-16, R02 M6.

**LST-23. The place field keeps the old choice after new typing** (Medium)  
The wrong locality is sent without notice, also in the price estimate and in adverts.  
Repair: Typing clears the choice until one is picked.  
Where: `apps/web/components/place-input.tsx:29-57`  
Tasks: S3-09. From: R01 F-14.

**LST-24. The version check on edits is optional** (Medium)  
Without If-Match two tabs overwrite each other.  
Repair: Require it on edits.  
Where: `apps/server/src/modules/offers.ts:44-47`  
Tasks: S2-10, S3-14. From: R01 F-33.

**LST-25. Registration numbers are never asked for** (Medium)  
The reviewer sees an empty number, and one fraud signal can never fire.  
Repair: A number field with a format for each state.  
Where: `apps/web/app/[lang]/account/sections/offer.tsx:404-439`, `apps/server/src/modules/media.ts:367-412`  
Tasks: S2-13, S2-31, S3-01. From: RC M26.

**LST-26. Land can go live without a boundary** (Medium)  
It is compulsory only for part of a khasra. Road access, land use and conversion are optional too.  
Repair: Compulsory for plots and farmland, or a clear Not given on the page. The rule set decides.  
Where: `apps/server/src/matching.ts:79-82`  
Tasks: S2-12, S3-09. From: R02 M5.

**LST-27. The listing form gets stuck on phones** (Medium)  
Location errors are silent, a cleared coordinate jumps back, and drawing has no Done button.  
Repair: Messages for each failure, free editing of numbers, and Done and Clear buttons.  
Where: `apps/web/app/[lang]/list/list-form.tsx:60-110`, `apps/web/app/[lang]/list/list-form.tsx:315-325`, `apps/web/app/[lang]/list/list-form.tsx:435-460`  
Tasks: S3-09. From: PI 5.

**LST-28. Some crossed boundaries pass (suspected)** (Low)  
Overlapping edges in one line are not found.  
Repair: Refuse repeated corners and overlapping edges.  
Where: `apps/server/src/geo.ts:31-44`  
Tasks: S2-12. From: PF 16.

**LST-29. A draft's address, pin, area and boundary cannot be changed** (Medium)  
Only the terms can be edited. The seller must start again.  
Repair: Let the only seller of an unpublished property edit it. Offer a preview of the page.  
Where: `apps/server/src/modules/offers.ts:303-336`, `apps/web/app/[lang]/account/sections/offer.tsx`  
Tasks: S2-10, S3-01. From: R04 F-22, PF 17.

**LST-30. Permission requests can be used to send SMS to strangers** (Medium)  
Twenty a day per account to any number, sent inside the request, without the broker's name or the property.  
Repair: Limit by receiving number, one request for each property, add the details, and send through the queue.  
Where: `apps/server/src/modules/offers.ts:447-508`  
Tasks: S2-13, S3-06. From: R03 L-04, R05 B-12, R06 F-41, R07 B-12, R10 M5.

**LST-31. Old permission requests block the change of the hash key** (Medium)  
Their hashes cannot be made again, so the old key must be kept.  
Repair: Requests end after 30 days with a notice.  
Where: `apps/server/src/rotate.ts:26-55`, `apps/server/src/modules/offers.ts:536-549`  
Tasks: S2-13, S2-18. From: R08 L7, R09 F-13.

**LST-32. Copied photos are found only on other properties, and each upload scans all photos** (Low)  
A copy by another seller of the same property is not shown.  
Repair: Also show it for the same property, and use an indexed first step.  
Where: `apps/server/src/processing.ts:97-126`  
Tasks: S2-30. From: RC L12, R08 L6.

**LST-33. Closing a state leaves its listings live** (High)  
The rule set is read only when an offer goes live.  
Repair: Closing a state pauses its offers with a notice. Opening it checks them again.  
Where: `apps/server/src/publishing.ts:314-325`  
Tasks: S2-08, S2-09. From: R06 F-09.

**LST-34. A staff visit proves less than its label says** (Medium)  
Coordinates can be typed, photos have no place of their own, and 200 m is accepted for a flat.  
Repair: Use the phone's position with its accuracy, keep the photo's own time and place privately, require photos, and use 50 m for buildings.  
Where: `apps/server/src/modules/staff.ts:823-853`, `apps/server/src/modules/staff.ts:977-1026`, `apps/server/src/settings.ts:5`  
Tasks: S2-07. From: R02 M7, R04 F-30, R05 B-25, R09 F-28.

**LST-35. The label for edited pictures depends on the seller** (Low)  
Nothing looks for editing marks, and the seller can remove the label.  
Repair: Read editing marks in the file, never let the seller clear a mark set by us, and ask the lawyer about the IT Rules.  
Where: `apps/server/src/modules/media.ts:81-126`, `apps/server/src/modules/media.ts:223-267`  
Tasks: S2-30, S2-31. From: R05 B-14.

**LST-36. Limits set by law are written into error texts** (Low)  
Three months and 5 decimals appear whatever the state's rules say.  
Repair: Fill the text from the rule set.  
Where: `apps/server/src/errors.ts:59-68`  
Tasks: S1-12. From: R04 L-7.

**LST-37. A co-owner can withdraw every broker's permission** (Medium)  
The route is made for one owner.  
Repair: Withdraw only one's own permission. Others go to staff.  
Where: `apps/server/src/modules/offers.ts:607-633`  
Tasks: S2-13. From: R07 B-29.

### Photos, videos and papers

**MED-01. Good PDFs are refused at random, and bad ones can pass** (High)  
The raw bytes are searched for short words such as /JS. In a simulation 22% of 5 MB and 50% of 20 MB random files were refused. Programs inside compressed parts are not seen.  
Repair: Read the PDF structure with a maintained library in a separate process and judge the actions it holds.  
Where: `apps/server/src/processing.ts:165-169`  
Tasks: S2-30. From: RC H4, R09 F-06.

**MED-02. A damaged or very large chat picture fails for ever** (Medium)  
The error is not a refusal, so the job comes back each hour and wakes the person on call.  
Repair: Refuse with a reason, and accept 200 megapixel phones by reducing while reading.  
Where: `apps/server/src/processing.ts:172-179`  
Tasks: S2-30, S3-05. From: RC M13.

**MED-03. One free account can fill the disk** (High)  
About 13.6 GB for each offer and 60 offers a day. Upload rows have no limit.  
Repair: A total for each account, a daily limit, smaller videos and an alarm for free space.  
Where: `apps/server/src/settings.ts:22-31`, `apps/server/src/modules/media.ts:81-126`, `apps/server/src/modules/media.ts:175-202`  
Tasks: S2-31, S3-05. From: RC M11, R05 B-07, PF 6.

**MED-04. Common iPhone files are refused** (High)  
Videos often carry extra tracks that the reader rejects (suspected, strong). HEIC photos, WebM videos and PDF floor plans are refused although the requirements list them.  
Repair: Blank unknown tracks instead of refusing. Convert HEIC and make small video copies in the media worker.  
Where: `apps/server/src/media-formats.ts:58-87`, `apps/server/src/processing.ts:30-36`, `docs/03-requirements.md:94-103`  
Tasks: S2-30, S6-12. From: RC M21, R01 F-41, R02 L8, R07 B-23.

**MED-05. One worker reads all pictures, and long jobs are started twice** (High)  
Text reading holds back every photo. A 1 GB video can pass the 300 second limit. Two jobs share one reader.  
Repair: Separate queues with their own limits, text reading after the photo is ready, one reader for each job and a queue-depth alarm.  
Where: `apps/server/src/worker.ts:46-51`, `apps/server/src/jobs.ts:20`, `apps/server/src/read-text.ts:6-22`  
Tasks: S2-16, S2-32. From: R03 M-09, R03 L-12, R10 C4.

**MED-06. Photos are served by the API, with a session lookup for each file** (High)  
Every picture uses the same process and the same ten connections as search and chat. A second server would not have the files.  
Repair: No lookup for public files, served by the edge from shared storage.  
Where: `apps/server/src/http.ts:67-74`, `apps/server/src/modules/media.ts:69-79`, `apps/server/src/files.ts:15`  
Tasks: S1-13, S4-08. From: R10 C5.

**MED-07. New pictures become public without any check of their content** (High)  
Only phone numbers are searched for. Files added to a live offer appear at once, and hosted tours at once too.  
Repair: Screen for nudity and shock with a local model or a supplier, hold doubtful files, and watch new accounts closely.  
Where: `apps/server/src/modules/media.ts:81-126`, `apps/server/src/processing.ts:30-149`  
Tasks: S2-32, S3-05. From: RC H9.

**MED-08. Hindi digits in pictures are not read** (Low)  
Only the English model is loaded.  
Repair: Add the Hindi model and test with painted signs.  
Where: `apps/server/src/read-text.ts:11`  
Tasks: S2-30. From: R07 B-23, PP H1.

**MED-09. Two photos can share the same place in the order** (Low)  
Make it first swaps only two rows.  
Repair: Save the whole order in one change.  
Where: `apps/web/app/[lang]/account/sections/media-manager.tsx:89-96`, `apps/server/src/modules/media.ts:223-266`  
Tasks: S2-31, S3-05. From: R08 L1.

**MED-10. Upload faults on our disk look like success** (Medium)  
The error is swallowed, so a full disk makes the browser try for ever. A partly written block is counted as whole.  
Repair: Stop only for a dropped connection. Count written bytes and answer 503 for a disk fault.  
Where: `apps/server/src/files.ts:21-40`  
Tasks: S2-31. From: R06 F-07, PF 18.

**MED-11. A file is moved before the order is saved** (Low)  
If the save fails, the photo is already gone.  
Repair: Move after the save, through the queue.  
Where: `apps/server/src/modules/duties.ts:151-162`  
Tasks: S2-06. From: R10 L9.

**MED-12. A paper that was withdrawn can come back as ready** (Low)  
The last step updates without checking the state.  
Repair: Update only while it is still being checked.  
Where: `apps/server/src/processing.ts:183-193`  
Tasks: S2-30. From: R06 F-40.

**MED-14. The mark that tells files apart covers only the first megabyte** (Low)  
Two long files with the same start count as one, and only one is shown on a property page.  
Repair: Compute it over the whole file while it is read.  
Where: `apps/server/src/processing.ts:92-94`, `apps/server/src/modules/properties.ts:137-141`, `apps/server/src/modules/search.ts:123-126`  
Tasks: S2-30. From: R04 N1.

**MED-13. Papers may not open in Chrome, and are read whole into memory** (Low)  
The sandbox header is blocked by some versions (suspected).  
Repair: Show pictures of the pages to reviewers and stream downloads.  
Where: `apps/server/src/modules/media.ts:335-353`  
Tasks: S2-31. From: RC L6, R10 M13.

### Search and prices

**SRC-01. There is no search by words** (High)  
People cannot type a project, a builder, a landmark or 2 BHK Shankar Nagar. The API guide says they can.  
Repair: A text field over place, address, project and builder, with the number of bedrooms and the type read from the text.  
Where: `apps/server/src/modules/search.ts:18-86`, `docs/07-api.md:94`  
Tasks: S4-02. From: R01 E1, R03 M-04, R06 F-30, R08 H3, R09 F-02.

**SRC-02. Typing Raipur shows Nava Raipur** (High)  
There is no row for the city, and the sound key of Raipur is found inside that of Naya Raipur.  
Repair: Cities and districts as places of their own, exact names first, sound matches last.  
Where: `apps/server/src/modules/places.ts:13-43`, `apps/server/src/names.ts:47-67`, `apps/server/src/seed.ts:35`  
Tasks: S2-08, S2-12, S4-02. From: R08 H3.

**SRC-03. Changing a filter drops the drawn area** (High)  
The form has no fields for box, shape, near or within.  
Repair: Carry them as hidden fields, and keep the map position in the address.  
Where: `apps/web/app/[lang]/search/page.tsx:130-204`  
Tasks: S3-11. From: RC M22, R01 F-19, R03 M-02, R04 L-11.

**SRC-04. Best order leaves out listings and differs from the published policy** (High)  
Only the 1,000 most recently confirmed are ranked. The policy names closeness and newness, which the code does not use, and an area sort that does not exist. Sellers are also ordered differently from the policy.  
Repair: Rank in one step and write the policy from the same constants.  
Where: `apps/server/src/modules/search.ts:88-93`, `apps/server/src/modules/search.ts:153-170`, `docs/legal/listing-ranking-policy.md:17-31`  
Tasks: S2-33, S4-12. From: R01 F-20, R02 L7, R03 M-10, R04 M-8, R06 F-24, R06 F-36, R07 B-08, R08 H7, R09 F-08, R10 M3, PF 1.

**SRC-05. Map values are not checked** (Medium)  
Impossible coordinates give empty results or errors.  
Repair: The same limits as for a pin.  
Where: `apps/server/src/modules/search.ts:29-49`, `apps/server/src/modules/search.ts:71-84`  
Tasks: S2-33. From: PF 3, PF 13.

**SRC-06. Unreadable filters are ignored without a word** (Medium)  
A wrong price is dropped, and a wrong bedroom or page value says the search is not answering.  
Repair: Show the field with a message and keep the rest.  
Where: `apps/web/app/[lang]/search/page.tsx:38-92`  
Tasks: S2-33, S3-11. From: RC L4, PI 4, R06 F-34.

**SRC-07. Cards show prices outside the filter** (Medium)  
The range covers all sellers, not the matching ones.  
Repair: Show the matching price first, then the full range.  
Where: `apps/server/src/modules/search.ts:146-152`  
Tasks: S2-33, S3-11. From: R03 L-06.

**SRC-08. Map numbers are wrong above 20,000 properties, and each move sends a request** (Medium)  
The first 20,000 are taken in no order.  
Repair: Count in the database for each square, and wait a moment after moving.  
Where: `apps/server/src/modules/search.ts:219-237`, `apps/web/app/[lang]/search/parts.tsx:70-106`  
Tasks: S2-33, S3-11. From: R06 F-37, R10 M6, PF 8, PF 24, PI 12.

**SRC-09. Alerts miss listings** (High)  
Only the newest 20 are compared and the marker then moves on. A new seller on an old property is never reported. Searches wait without order.  
Repair: Follow offers by publication time from the last marker and take the longest waiting first.  
Where: `apps/server/src/clock.ts:287-331`, `apps/server/src/modules/search.ts:149`  
Tasks: S2-17. From: RC M16, R01 F-22, R02 L2, R03 L-05.

**SRC-10. Disputed properties count in the monthly prices** (Medium)  
The job does not leave out frozen ones, although all other figures do.  
Repair: Leave them out and compute the affected months again.  
Where: `apps/server/src/clock.ts:568-582`  
Tasks: S2-17. From: R01 F-21, R04 L-3, R06 F-21, R08 M9.

**SRC-11. Two pages use different minimum numbers of records** (Low)  
10 on one page and 30 on the other.  
Repair: One setting.  
Where: `apps/server/src/modules/insights.ts:9`, `apps/server/src/modules/places.ts:65-75`  
Tasks: S2-08, S2-17, S3-17. From: R05 B-22, R09 F-31, PF 10.

**SRC-12. Results end at 1,000 without saying so** (Low)  
The next page simply stops.  
Repair: Say so and suggest a filter.  
Where: `apps/server/src/modules/search.ts:208-216`  
Tasks: S2-33, S3-11. From: PF 23.

**SRC-13. The place list is slow for a whole country and has no limit** (Medium)  
Short texts read every row on each key press.  
Repair: At least two letters, an index-friendly query, a short cache and a limit.  
Where: `apps/server/src/modules/places.ts:13-43`  
Tasks: S2-08. From: R10 M4.

**SRC-14. Comparing shows 1 Jan 1970, and items cannot be removed there** (Low)  
An unavailable property has no date.  
Repair: Say Not available and add Remove.  
Where: `apps/web/app/[lang]/compare/page.tsx:56-75`  
Tasks: S3-06, S3-17. From: RC L1, PI 22.

**SRC-15. The price estimate contradicts the plan's scope** (Low)  
The plan excludes automatic estimates. The page is honest that these are asking prices.  
Repair: Keep it, correct the plan, and state the unit in the API.  
Where: `docs/02-product-plan.md:25`, `apps/server/src/modules/market.ts:93-109`  
Tasks: S2-33, S4-12. From: R08 L8, PF 9.

**SRC-16. Distances use only six places** (Medium)  
No school or metro is loaded, and only straight lines are measured.  
Repair: Load a real list of landmarks. Travel time follows with a route supplier.  
Where: `apps/server/src/seed.ts:53-60`, `apps/server/src/modules/properties.ts:239-277`  
Tasks: S2-08, S3-10, S6-13. From: R01 E11, PF 11.

**SRC-17. The filters of a saved search cannot be changed** (Low)  
Only its name and how often it is sent can be. The person must delete it and start again.  
Repair: Open the search with its filters and save over the old one.  
Where: `apps/server/src/modules/search.ts:405-427`, `apps/web/app/[lang]/account/sections/saved.tsx`  
Tasks: S2-17, S3-06. From: R04 L-18.

### Chat, calls and visits

**CHT-01. Blocking does not stop a call that has started** (High)  
Answering, signals and changes to a visit do not look at blocks or at withdrawn permission.  
Repair: Check on each step, and end the call when a block or a withdrawal is saved.  
Where: `apps/server/src/modules/conversations.ts:386-431`, `apps/server/src/modules/conversations.ts:590-634`, `apps/server/src/modules/live-socket.ts:179-205`  
Tasks: S2-24. From: R01 F-05.

**CHT-02. End call can leave the microphone on** (High)  
The local devices stop only after the server agrees.  
Repair: Stop locally first, then tell the server.  
Where: `apps/web/app/[lang]/account/sections/call.tsx:229-234`  
Tasks: S3-03. From: RC H13.

**CHT-03. Calls ring only on account pages, and some never end** (High)  
A call from another chat, or while reading a listing, is not shown. Closing the tab leaves the call open in the records.  
Repair: One ringer on every page, an end message when leaving, and a server limit without a heartbeat.  
Where: `apps/web/components/ringer.tsx:17-47`, `apps/web/app/[lang]/account/[[...path]]/page.tsx:84`, `apps/server/src/clock.ts:360-384`  
Tasks: S2-17, S2-24, S3-03, S3-12. From: RC M20, R01 F-18.

**CHT-04. One side alone can say a visit took place** (High)  
That unlocks a review. The first to press can also block one with They did not come.  
Repair: Both sides answer, or one side with no objection for 72 hours. Disagreement goes to staff. Only then a review.  
Where: `apps/server/src/modules/conversations.ts:590-695`, `database/002_full_product.sql:147-159`  
Tasks: S2-25, S3-04. From: RC M18, R04 M-2, R05 B-04, R07 B-04, R09 F-05.

**CHT-05. A visit that has begun can be moved** (Medium)  
This avoids a no-show record.  
Repair: Refuse changes after the start.  
Where: `apps/server/src/modules/conversations.ts:607-611`  
Tasks: S2-25. From: R10 M1.

**CHT-06. Visits can be used to flood a person with SMS** (High)  
There is no limit on proposals or changes, and each one sends a new notice.  
Repair: One open proposal for each chat, a daily limit and grouped notices.  
Where: `apps/server/src/modules/conversations.ts:508-545`, `apps/server/src/modules/conversations.ts:590-634`  
Tasks: S2-25. From: RC M3.

**CHT-07. The door number disappears after the visit** (Medium)  
It is shown only while the visit is confirmed.  
Repair: Show it after a completed visit too.  
Where: `apps/server/src/modules/conversations.ts:289-293`  
Tasks: S2-26, S3-04. From: R08 M6, R10 L8.

**CHT-08. A call the caller stopped is reported as missed** (Low)  
The other side gets a wrong notice.  
Repair: A cancelled state.  
Where: `apps/server/src/modules/conversations.ts:395-423`  
Tasks: S2-24. From: R09 F-24.

**CHT-09. A call can connect without sound** (Medium)  
Signals sent before the page is ready, or while the socket is closed, are lost.  
Repair: Keep signals until both sides are ready, and show Reconnecting.  
Where: `apps/web/app/[lang]/account/sections/call.tsx:64-123`, `apps/web/lib/live.ts:21-25`  
Tasks: S2-24, S3-03. From: R02 L3, R08 L10.

**CHT-10. Relay passwords are given to anyone, at any time** (Medium)  
Four hours, with no call and no limit.  
Repair: Only for a running call, for a short time, with a limit.  
Where: `apps/server/src/modules/conversations.ts:435-441`  
Tasks: S2-24. From: R03 L-02, R05 B-11.

**CHT-11. Unread numbers are wrong, and a blocked person sees only an error** (Low)  
The count covers the last 50 notices. The site header shows no number.  
Repair: A real count, a number in the header, and a clear text.  
Where: `apps/server/src/modules/identity.ts:472-486`, `apps/web/components/account-link.tsx`, `apps/web/app/[lang]/account/sections/chat.tsx:180-257`  
Tasks: S2-23, S3-04, S3-12. From: RC L10, R02 L9, R08 L4.

**CHT-12. Quiet hours do less than they say** (Low)  
They hold back calls only, and not when both sides allowed calls.  
Repair: Hold SMS and email in those hours except for security, and explain the exception.  
Where: `apps/server/src/modules/conversations.ts:358-370`, `apps/server/src/clock.ts:235-284`  
Tasks: S2-15, S2-16, S2-24. From: R05 B-13, R07 B-11.

**CHT-13. Contact can fail on old browsers (suspected)** (Low)  
Without a random id an empty one is sent, and the draft is cleared too early.  
Repair: A fallback id, and clear only after success.  
Where: `apps/web/app/[lang]/property/[id]/parts.tsx:262-316`  
Tasks: S3-10. From: PI 7.

**CHT-14. Busy sellers lose older chats and offers** (Medium)  
Lists stop at 100 or 200 without more pages, search or filters.  
Repair: Pages and filters on all lists.  
Where: `apps/server/src/modules/offers.ts:253-296`, `apps/server/src/modules/conversations.ts:265-275`  
Tasks: S2-26, S3-04, S3-06. From: RC M27.

**CHT-15. A chat can never be closed** (Low)  
The field exists and is never set.  
Repair: Set it when an offer ends and the period has passed, or remove the field.  
Where: `apps/server/src/modules/conversations.ts:77`  
Tasks: S2-26. From: R04 L-12.

### Trust, complaints and reviews

**TRU-01. A visitor cannot report a message, though the page says so** (Medium)  
The row rule hides the message, so the answer is always not found.  
Repair: Ask for sign-in for messages, and say it.  
Where: `apps/server/src/modules/trust.ts:69-99`, `apps/web/app/[lang]/report/page.tsx:28-31`  
Tasks: S2-28, S3-15. From: R01 F-25.

**TRU-02. Complaints are not confirmed, copied or open to more evidence** (High)  
Nothing is sent within 48 hours unless staff reply. The policy promises a copy and added evidence. The person in charge is not shown.  
Repair: Automatic confirmation with number and copy, replies and files from the reporter, the desk in charge, and a page to the duty person for the two-hour kinds.  
Where: `apps/server/src/modules/trust.ts:56-169`, `docs/legal/grievance-policy.md:14-28`, `apps/web/app/[lang]/report/forms.tsx:43-61`  
Tasks: S2-28, S3-04, S3-06, S3-15. From: R02 M11, R03 M-05.

**TRU-03. A banned person cannot appeal** (High)  
A ban ends sessions. Offers removed by a ban have no removal record, so their appeal is refused too. A reopened offer can fail with error 500.  
Repair: A limited sign-in that opens only the appeal, a record for each offer, and a clear answer if another offer exists.  
Where: `apps/server/src/modules/trust.ts:188-235`, `apps/server/src/modules/trust.ts:367-375`, `apps/server/src/modules/staff.ts:672-688`  
Tasks: S2-02, S2-19, S3-15. From: RC M31, RC L8, R01 F-30.

**TRU-04. The public trust report is wrong and incomplete** (Medium)  
Appeals count as upheld reports, removals by a ban are missing, and three promised figures are not there.  
Repair: Count each kind on its own, add fake listing rate, first answer time and refund time, and show the running month.  
Where: `apps/server/src/clock.ts:587-609`, `apps/server/src/modules/trust.ts:211-227`  
Tasks: S2-17, S3-15. From: R03 M-08, R07 B-26, R09 F-12.

**TRU-05. Fraud signals stop after the first 200, and linked accounts are not found** (Medium)  
The limit comes before the check for known signals.  
Repair: Leave out known ones first. Add shared devices, papers and contacts as a signal for staff.  
Where: `apps/server/src/clock.ts:499-541`  
Tasks: S2-17, S6-14. From: R01 F-31.

**TRU-06. False urgent reports can bury real ones** (Medium)  
Twenty a day per address, any kind, any subject.  
Repair: Group by subject, limits by person and in total, and a quick close for spam.  
Where: `apps/server/src/modules/trust.ts:14-101`  
Tasks: S2-28. From: R04 F-29, R05 B-18.

**TRU-07. Requests to lawyers and surveyors reach nobody** (Medium)  
No notice, no contact field and no status change. The page is fixed to Chhattisgarh.  
Repair: Contact details, delivery with consent, answers and a staff list. Hide the page until one real partner exists.  
Where: `apps/server/src/modules/commerce.ts:425-488`, `database/002_full_product.sql:85-105`, `apps/web/app/[lang]/account/sections/experts.tsx:24-105`  
Tasks: S2-29, S3-06, S3-08. From: RC M24, R04 M-14, R04 L-10, R07 B-19, R08 M14.

**TRU-08. Tell me when this state opens tells nobody** (Medium)  
The row is saved and never read.  
Repair: Send a notice when the state opens, and show the number waiting to staff.  
Where: `apps/server/src/modules/places.ts:89-99`, `apps/web/app/[lang]/account/sections/offer-extras.tsx:143-166`  
Tasks: S2-08, S3-08. From: RC M25, R03 M-11, R05 B-10, R08 H4.

**TRU-09. The seller page shows only one role, and ids are public** (Low)  
A person can be owner of one and broker of another.  
Repair: The role beside each offer. Ids are acceptable, since the page address needs them.  
Where: `apps/web/app/[lang]/seller/[id]/page.tsx:39`  
Tasks: S2-25, S3-10, S3-17. From: R07 B-29, R06 F-39.

**TRU-10. Appeal to the government committee is not mentioned** (Medium)  
The policy names other bodies but not the Grievance Appellate Committee.  
Repair: Add it with the lawyer.  
Where: `docs/legal/grievance-policy.md:32-34`  
Tasks: S5-06. From: PV H9.

### Notices and background work

**NOT-01. SMS without a registered template is dropped and marked as sent** (Critical)  
Only the sign-in template is required. Visit, security, legal, incident and on-call messages vanish. Brokers are told the owner was asked.  
Repair: Every template the code can send is checked at start. A message that was not sent is never marked as sent.  
Where: `apps/server/src/sms.ts:16-20`, `apps/server/src/env.ts:91`, `apps/server/src/clock.ts:259-278`, `apps/server/src/modules/offers.ts:489-505`, `deploy/site.env.example:27`  
Tasks: S2-13, S2-15, S5-02. From: R01 F-07, R02 H1, R03 H-01, R04 M-12, R05 B-12, R06 F-18, R07 B-02, R08 H2, R09 F-01.

**NOT-02. Sellers are not told about enquiries or the end of a listing** (High)  
Both go only to the site and the browser. After 14 days the listing is hidden. An account without a phone gets no email instead.  
Repair: SMS or email for the first message, the question about availability and the pause. Use a channel the person has. One tap to confirm.  
Where: `apps/server/src/notify.ts:10-17`, `apps/server/src/senders.ts:43-50`  
Tasks: S2-15, S3-06. From: RC H6, R02 M1.

**NOT-03. Messages are sent inside a database transaction, one at a time** (High)  
A slow supplier stops all other minute work. After 15 seconds the database ends the transaction and the message can be sent again. Notices older than a day are dropped in silence.  
Repair: Claim, save, send, then save the result. Several at once for each channel, and a count of what was given up.  
Where: `apps/server/src/clock.ts:235-284`, `apps/server/src/db.ts:12-22`  
Tasks: S2-16. From: RC M14, R03 M-07, R06 F-19, R07 B-28, R10 C3, R10 M9.

**NOT-04. Hourly work is skipped when the clock is late** (High)  
It runs only if the job starts in minute 0. All tasks wait for each other, and each start of a worker runs them all.  
Repair: A schedule for each task with its last run saved, a time limit, and an alarm when one is overdue.  
Where: `apps/server/src/worker.ts:53-56`, `apps/server/src/clock.ts:611-640`  
Tasks: S2-16. From: RC M15, R01 F-32, R03 M-07, R05 B-21, R06 F-33, R09 F-18, R10 L10.

**NOT-05. Listings can be hidden without a reminder** (Medium)  
The reminder is sent only between day 12 and 14, 200 at a time, with no record of who was asked.  
Repair: Pause only after a saved reminder at least 48 hours old.  
Where: `apps/server/src/clock.ts:21-73`  
Tasks: S2-17. From: RC M16, R07 B-10.

**NOT-06. Large deletions fail for ever** (High)  
They have no limit, run in one transaction and end after 10 seconds. Old chats go at 200 an hour.  
Repair: Small groups with a time budget and a longer limit for this work only.  
Where: `apps/server/src/clock.ts:421-565`, `apps/server/src/db.ts:18`  
Tasks: S2-16, S2-18. From: R10 H4.

**NOT-07. Security messages by SMS and email can be switched off** (Medium)  
Only the site channel is protected.  
Repair: At least one outside channel stays on.  
Where: `apps/server/src/modules/identity.ts:512-536`, `database/003_access.sql:29-36`  
Tasks: S2-23, S3-02. From: R01 F-34.

**NOT-08. Browser notices fail in silence** (Medium)  
Without keys nothing is sent but it is marked as sent. A broken message stops the handler, and the site name is fixed.  
Repair: Offer the channel only when it works, handle bad data, and take the name from the message.  
Where: `apps/server/src/senders.ts:15-41`, `apps/web/public/sw.js:1-12`  
Tasks: S2-15, S3-02, S3-17. From: RC L18, R03 L-08, R05 B-26, PP H3.

**NOT-09. Some SMS are only in English** (Low)  
The sign-in code, the request to an owner and the alert.  
Repair: Both languages, each with its registered template.  
Where: `apps/server/src/modules/identity.ts:132-136`, `apps/server/src/modules/offers.ts:493-497`  
Tasks: S2-15, S2-19. From: RC L17, R03 L-09.

**NOT-10. Opening the notices marks all as read** (Low)  
New ones are not marked next time.  
Repair: Mark each when opened, with a button for all.  
Where: `apps/web/app/[lang]/account/sections/notices.tsx:36-38`  
Tasks: S2-23, S3-06. From: R07 B-29.

**NOT-11. One account can register any number of browsers** (Low)  
There is no limit.  
Repair: Ten for each account, oldest out.  
Where: `apps/server/src/modules/commerce.ts:548-566`  
Tasks: S2-23. From: R09 F-37.

**NOT-12. Every sign-in costs an SMS** (Medium)  
A returning person is told each time, also on a known device.  
Repair: Only for a new device, by email first.  
Where: `apps/server/src/modules/identity.ts:87`, `apps/server/src/notify.ts:10-17`  
Tasks: S2-15, S2-19. From: R10 C3.

**NOT-13. Browser notices cannot work on iPhone** (Medium)  
They need a site that can be added to the home screen, and there is no manifest.  
Repair: A manifest, icons and a short guide.  
Where: `apps/web/public`, `apps/web/app/[lang]/layout.tsx`  
Tasks: S6-08. From: R04 M-15, R04 L-13.

### Payments and adverts (switched off)

**PAY-01. Nobody can pay, and refunds are never sent** (High)  
Plans start before any payment. There is no payment page and no call to a company. The plan says this is fully built.  
Repair: Keep it switched off. Build one adapter with payment page, confirmation, refund and daily comparison. A plan starts when it is paid.  
Where: `apps/server/src/modules/commerce.ts:92-135`, `apps/server/src/modules/commerce.ts:246-285`, `apps/server/src/clock.ts:386-418`, `docs/02-product-plan.md:17`  
Tasks: S7-02. From: R01 F-10, R02 M9, R03 H-03, R04 M-11, R07 B-06, R08 M13, R09 F-14, R09 F-35, PV C5.

**PAY-02. Real payment messages would be refused** (Medium)  
The signature is checked on rebuilt text, not on the bytes received.  
Repair: Keep the raw bytes for this route. Test with the company's own examples.  
Where: `apps/server/src/modules/commerce.ts:180-185`  
Tasks: S7-02. From: R01 F-26, R05 B-08, R06 F-26, R07 B-07.

**PAY-03. Adverts are charged for each page load** (Medium)  
Robots and reloads use up a budget. Type and price are ignored, and a registration can end while the advert runs.  
Repair: Charge once a day for each visitor when seen, match all filters, check the registration daily, and cap the day.  
Where: `apps/server/src/modules/commerce.ts:24-40`, `apps/server/src/modules/search.ts:203-207`, `apps/server/src/modules/commerce.ts:337-377`  
Tasks: S7-05. From: R01 F-37, R04 L-15, R06 F-20, R07 B-09, R08 M10, R09 F-07.

**PAY-04. A refused advert keeps the money** (Medium)  
No refund is made after a refusal.  
Repair: An automatic refund.  
Where: `apps/server/src/modules/commerce.ts:404-421`  
Tasks: S7-02. From: R07 B-17, R04 L-14.

### Speed and growth

**SCA-01. No page is cached, although the architecture says so** (High)  
Each visit to a public page is new database work. The home page runs about 12 queries.  
Repair: Cache public pages, clear them by property when something changes, and ask for the personal part from the browser.  
Where: `apps/web/lib/server-api.ts:10-28`, `apps/server/src/modules/market.ts:48-74`, `docs/04-architecture.md:236-244`  
Tasks: S4-03. From: RC L14, R02 M10, R05 B-20, R06 F-27, R10 C1.

**SCA-02. Search reads every matching offer each time** (High)  
The project's own test shows 762 ms with 50,000 properties and 50 people. The target is 500 ms with a million. An empty result starts up to 13 counts.  
Repair: One prepared row for each property, updated by the worker, with fitting indexes.  
Where: `apps/server/src/modules/search.ts:138-217`  
Tasks: S4-02. From: R02 M3, R10 C2, PV H7.

**SCA-03. Public pages can be copied without limit** (High)  
No limit on search, map, property, seller or place routes, and none at the edge.  
Repair: Limits at the edge and in the API, with room for shared addresses and known search engines.  
Where: `apps/server/src/modules/search.ts:194-237`, `apps/server/src/modules/properties.ts:70-289`, `deploy/Caddyfile`  
Tasks: S1-13, S4-07. From: RC M10, R01 F-36, R02 M3, R04 M-7, R05 B-03, R07 B-24, R08 M12, R09 F-09, PF 5.

**SCA-04. Live connections have no limit** (High)  
Anyone can open thousands. Each event is compared with every connection, and the session check fails above 65,535.  
Repair: A map by person, a limit by address and account, checks in groups, closing when a check fails, and random waiting before coming back.  
Where: `apps/server/src/modules/live-socket.ts:33-55`, `apps/server/src/modules/live-socket.ts:77-153`  
Tasks: S2-24, S4-04. From: RC L13, R06 F-23, R10 H1.

**SCA-05. Each page view writes to the database and counts robots** (Medium)  
Sellers see false interest, and busy listings fight for one row.  
Repair: One view for each visitor and day, collected and written in groups, without robots and without the seller.  
Where: `apps/server/src/modules/properties.ts:151-157`  
Tasks: S2-22. From: RC L5, R01 F-36, R03 L-14, R07 B-14, R08 L9, R09 F-19, PF 7.

**SCA-06. New listings in one locality wait for each other** (Medium)  
One lock covers the whole locality.  
Repair: Lock the identity and a small map square.  
Where: `apps/server/src/matching.ts:253-258`  
Tasks: S2-12. From: R10 M2.

**SCA-07. The chat list slows down with old messages** (Medium)  
It looks up the last message of every chat without an index.  
Repair: Order by the saved sequence and time on the chat.  
Where: `apps/server/src/modules/conversations.ts:255-273`  
Tasks: S2-26. From: R10 M12.

**SCA-08. All limits of one address share one row** (Low)  
Under load they wait for each other.  
Repair: One row for each time window.  
Where: `apps/server/src/http.ts:197-210`  
Tasks: S1-13. From: R10 M14.

**SCA-09. The server files fit only one small machine** (High)  
No connection pool, one process of each kind, no memory limit and no note on reading the figures from inside.  
Repair: PgBouncer, several processes, limits, and an internal address for figures.  
Where: `apps/server/src/db.ts:13`, `deploy/marketplace-api.service`, `deploy/Caddyfile:8-11`  
Tasks: S4-07. From: R10 H5.

**SCA-10. No test proves the speed** (High)  
The only figures come from one laptop, and the scripts are not in the project.  
Repair: A load test in the project with a million made-up properties, run before each stage opens.  
Where: `docs/04-architecture.md:418-429`, `apps/web/e2e/landing.spec.ts:48-73`  
Tasks: S4-11. From: PP H2, PV H7.

### Website

**WEB-01. Hindi pages show English messages beside fields** (High)  
Field errors come straight from the English code.  
Repair: Send a code for each field error, and keep the texts in both languages.  
Where: `apps/server/src/http.ts:106-116`, `apps/server/src/matching.ts:42-102`, `apps/web/components/forms.tsx:68-97`  
Tasks: S1-13, S2-12, S3-14. From: R01 F-35, R08 M17.

**WEB-02. Changing the language loses the search** (Medium)  
Filters, the chosen price view and the subject of a report are dropped.  
Repair: Carry the whole address.  
Where: `apps/web/components/chrome.tsx:7-42`, `apps/web/components/page.tsx`  
Tasks: S3-12. From: RC L2, R01 F-40, R04 F-26, R08 L2, PI 13.

**WEB-03. The map cannot be used with a keyboard** (High)  
Moving, pins and shapes need a pointer. Marker addresses are not checked for their kind (safe today).  
Repair: Keys and buttons for each action, a list of the same results, and only our own addresses.  
Where: `apps/web/components/map.tsx:142-183`  
Tasks: S3-13. From: PI 1, PI 3.

**WEB-04. The photo viewer gives little guidance** (Low)  
No spoken position, no loading sign, and 360 videos cannot be paused.  
Repair: Announce the position, add pause, and stop when closed.  
Where: `apps/web/components/gallery.tsx:71-225`, `apps/web/components/panorama.tsx:37-136`  
Tasks: S3-16. From: PI 9, PI 10.

**WEB-05. Some parts are tight on small phones** (Low)  
The filter panel, the sellers table on the home page and a double menu for screen readers.  
Repair: Stack the table, mark the filter button as open or closed, and show one menu at a time.  
Where: `apps/web/app/[lang]/search/search.module.css:156-191`, `apps/web/app/[lang]/page.module.css:438-471`  
Tasks: S3-11, S3-12, S3-17. From: PI 8.

**WEB-06. The land drawing on the home page is only for a pointer** (Low)  
The example cards cannot be reached with keys.  
Repair: Add buttons or a text.  
Where: `apps/web/components/land-map.tsx:94-128`  
Tasks: S3-13, S3-17. From: R01 F-46, PI 15.

**WEB-07. Some failures are silent** (Low)  
A refused location does nothing. The error page only reloads.  
Repair: Say what happened, and use the reset function.  
Where: `apps/web/app/[lang]/property/[id]/parts.tsx:144-201`, `apps/web/app/[lang]/error.tsx`  
Tasks: S3-10, S3-17. From: PI 14, PI 18.

**WEB-08. A draft can be written under a new key (suspected)** (Low)  
When the key changes, the old value may be saved for the new one.  
Repair: Load and save in one step for each key.  
Where: `apps/web/components/use.ts:50-76`  
Tasks: S3-09. From: R01 F-44.

**WEB-09. Projects have no name** (Medium)  
The directory shows the locality as the title of every project.  
Repair: A project name, compulsory for projects.  
Where: `apps/web/app/[lang]/projects/page.tsx:74-97`, `apps/web/components/home-sections.tsx:71-87`  
Tasks: S2-12, S3-09, S3-17. From: R01 F-39.

**WEB-10. The map helper file may be missing after a build (suspected)** (Medium)  
Its address depends on how the site is packed.  
Repair: A browser test on the built site that a map tile appears.  
Where: `apps/web/components/map.tsx:87`  
Tasks: S3-13. From: R01 F-43.

**WEB-11. Some labels promise too much** (Low)  
Check a RERA number opens only a guide. Example sellers on the home page need a clearer mark.  
Repair: Rename it, and mark examples as examples.  
Where: `apps/web/components/home-sections.tsx:48`, `apps/web/lib/copy.ts:40-44`  
Tasks: S3-17. From: R03 L-10, PV M8.

**WEB-12. One style file is used nowhere** (Low)  
message.module.css has no page that loads it.  
Repair: Delete it.  
Where: `apps/web/components/message.module.css`  
Tasks: S3-17. From: R06 N1.

### Search engines and sharing

**SEO-01. The site can hardly be found or shared** (High)  
Search pages are hidden from search engines. The site list leaves out places, projects and prices, and breaks when the API is down. No site address, canonical links, share pictures or structured data. Addresses are bare ids.  
Repair: One helper for page data, pages for city, locality and type with real listings and text, readable addresses, a divided site list and share pictures.  
Where: `apps/web/app/sitemap.ts:5-16`, `apps/web/app/[lang]/layout.tsx:17-25`, `apps/web/app/[lang]/property/[id]/page.tsx:24-36`, `apps/web/app/[lang]/locality/[id]/page.tsx`  
Tasks: S4-06. From: RC M32, R01 F-40, R01 F-45, R03 M-03, R04 F-28, R06 F-35, R09 F-38, R09 F-39, R10 M11, PI 2, PI 11, PI 20.

### Map border

**MAP-01. The official border of India is not guaranteed on the map** (High)  
Layers are left out by their name in a foreign style file. No official line is drawn, no picture test exists although two documents say so, and visitors' addresses go to a third party. The map cannot zoom out past level 8, which lowers the risk.  
Repair: Decided (D-15): a paid supplier from the start, with the official border confirmed in writing and a picture test on each change.  
Where: `apps/web/components/map.tsx:30-38`, `apps/web/next.config.ts:5-7`, `docs/04-architecture.md:96-98`  
Tasks: S3-13. From: R05 B-09, R06 F-16, R07 B-30, R08 H6, R09 F-21, R10 H7, R10 M8, PV H3.

### Running the service

**OPS-01. The example settings stop every program** (Critical)  
Empty values for METRICS_TOKEN and TURN_SECRET fail the length check at start.  
Repair: Treat empty as not set, and test the example file.  
Where: `deploy/site.env.example:38-41`, `apps/server/src/env.ts:74-79`  
Tasks: S0-05. From: R08 H1.

**OPS-02. Several dangerous settings are not checked at start** (High)  
PROXY_HOPS at 0 makes all visitors share one limit. Push keys, the payment secret, the figures token and a separate backup disk are not checked.  
Repair: Check each one and add a command that lists every problem.  
Where: `apps/server/src/env.ts:32`, `apps/server/src/env.ts:85-107`  
Tasks: S0-05. From: RC M12, R01 F-49, R09 F-27, PF 15.

**OPS-03. Backups can miss files, overlap and hold the database for hours** (High)  
Files are copied after the snapshot ends. Restore does not look for missing ones. After a stop halfway it refuses to run again.  
Repair: Hold deletions during a backup, compare every file named in the database, one run at a time, tables side by side, and a restore that can start again.  
Where: `apps/server/src/backup.ts:141-177`, `apps/server/src/backup.ts:240-271`, `deploy/marketplace-backup.service`  
Tasks: S2-34, S4-09, S5-03. From: R01 F-23, R06 F-25, R10 M7.

**OPS-04. No check runs by itself** (High)  
The workflow starts only by hand and leaves out the browser tests. Module borders and page size are not checked, though the documents say so.  
Repair: Run on every change, browser tests in a second job, no merge without green, plus checks for secrets and packages.  
Where: `.github/workflows/check.yml:3-24`, `package.json:14`  
Tasks: S0-03. From: RC L15, R01 F-38, R07 B-13, R08 M18, PP C1, PP M5.

**OPS-05. The tests leave out what matters most for launch** (Medium)  
Safety switches are off, migrations 004 to 008 have no rule tests, restore compares six tables, ports are fixed, and no journey runs on a phone in Hindi.  
Repair: See task S0-04 and S3-18.  
Where: `vitest.config.ts:21-22`, `apps/server/test/database.test.ts:33-51`, `apps/server/test/backup.test.ts:104-131`, `apps/server/test/crash.test.ts:11-35`, `apps/web/e2e/inspect.ts:14-27`, `apps/web/lib/copy.test.ts`  
Tasks: S0-04, S3-18. From: R05 B-27, PP H1, PP H4, PP M1, PP M2, PP M3, PP M4, PP M6, PP M7, PP L1, PP L2.

**OPS-06. Ready says yes when the disk is full** (Low)  
Only the database is asked. It also looks up the session.  
Repair: Test that a small file can be written, without a session lookup.  
Where: `apps/server/src/http.ts:98-102`  
Tasks: S1-13, S4-13. From: R02 L1, R08 L3, R09 F-26, R10 L1.

**OPS-07. The page policy allows scripts inside the page and any live address** (Medium)  
unsafe-inline and open ws: and wss:. No way to insert a script was found.  
Repair: A one-time number for each page, exact addresses, and HSTS on API answers.  
Where: `apps/web/next.config.ts:11-16`  
Tasks: S4-10. From: R09 F-32, R10 L5, PP C2.

**OPS-08. Legal pages are read from the documents folder while running** (Medium)  
A smaller package without that folder gives error 500 on the terms.  
Repair: Include the texts when the site is built.  
Where: `apps/web/app/[lang]/legal/[doc]/page.tsx:32`  
Tasks: S3-15. From: R10 L4.

**OPS-09. Up to a day of data can be lost** (Medium)  
There is one nightly copy. The target says five minutes.  
Repair: Continuous copying of the database log to a second place.  
Where: `deploy/marketplace-backup.timer`, `docs/04-architecture.md:15-30`  
Tasks: S4-09, S5-03. From: RC L16.

**OPS-10. Nobody is told when the alarm itself fails** (Low)  
One message an hour, through the same sender that may be down. The figures repeat a header line.  
Repair: An outside watcher that expects a sign of life, and a second channel.  
Where: `apps/server/src/clock.ts:212-232`, `apps/server/src/metrics.ts:48-50`  
Tasks: S4-13. From: R10 L2.

**OPS-11. There is no place to run it** (Critical)  
No server, no domain, no second zone, and the server files were never used.  
Repair: Track X-01 and stage 5.  
Where: `deploy/README.md`  
Tasks: S4-07, S5-01. From: PV C3, PV M9, PV H5.

### Documents

**DOC-01. Documents claim things the code does not do** (Medium)  
All data encrypted, the worker cannot read papers, both sides see checks before a visit, audit copied elsewhere, picture test for borders, page size stops the build, requirement numbers in test names, text search, complete download, storage in the ready check, limits in the site list and others.  
Repair: Go through each claim and make the document or the code true. Afterwards a change of behaviour changes its document in the same step.  
Where: `docs/02-product-plan.md:17`, `docs/04-architecture.md:96-98`, `docs/04-architecture.md:205`, `docs/04-architecture.md:243`, `docs/04-architecture.md:260`, `docs/04-architecture.md:290`, `docs/06-data-model.md`, `docs/07-api.md:94`, `docs/07-api.md:193`, `docs/10-testing-operations.md:21`, `docs/13-launch-readiness-plan.md:82`  
Tasks: S4-12. From: R01 F-38, R02 M8, R02 L7, R02 L10, R04 M-9, R06 F-29, R08 M18, R09 F-33, R10 L3, PV L2.

### Law, for the lawyer

**LAW-01. Draft legal pages with empty brackets are served and accepted at sign-in** (Critical)  
No company, no officer, no Hindi text. The route shows Do not publish to every visitor.  
Repair: The lawyer's texts in both languages (X-04). Until then production refuses to show a draft.  
Where: `apps/web/app/[lang]/legal/[doc]/page.tsx:32-46`, `apps/web/app/[lang]/sign-in/sign-in.tsx:103-107`, `docs/legal/terms-of-use.md`  
Tasks: S3-15, S5-06. From: R01 F-28, R02 M12, R03 H-02, R04 M-13, R06 F-03, PV C6, PV M1.

**LAW-02. No listing can go live before the state rules are reviewed** (Critical)  
The Chhattisgarh rules start closed and unreviewed, which is right.  
Repair: X-05, then an administrator enters version 2.  
Where: `apps/server/src/seed.ts:166-180`, `apps/server/src/manage.ts:62-67`  
Tasks: S5-06. From: PV H1.

**LAW-03. Open questions on registration and duties** (High)  
RERA agent status in each state, E-Commerce Rules from 1 January 2027 with a yearly dark-pattern audit, retention under DPDP Rule 8(3), CERT-In reports in six hours, farmland and tribal land, badge wording. The dates come from the reports and the project's documents, and need the lawyer's word.  
Repair: X-04. Practise the six-hour and 72-hour reports in stage 5.  
Where: `docs/02-product-plan.md:133-176`, `docs/09-privacy-security.md`  
Tasks: S5-06. From: PV H10, PV M2, PV M3, PV M4, PV M6, PV M7.

**LAW-04. The name Naksha is not checked** (Medium)  
It is a working name in three places.  
Repair: X-12, one setting for the name.  
Where: `apps/web/lib/site.ts:2`, `apps/server/src/env.ts:34`  
Tasks: S3-17, S5-06. From: PV L1.

### Waiting on others

**EXT-01. Identity checks have no supplier** (High)  
Staff look at each card, which will not scale.  
Repair: X-06, then S6-11.  
Where: `apps/server/src/modules/staff.ts:700-731`  
Tasks: S6-11. From: PV C4.

**EXT-02. Calls to ordinary phones do not exist** (Medium)  
Declared as waiting.  
Repair: X-08, then S7-03.  
Where: `apps/server/src/modules/commerce.ts:48`  
Tasks: S7-03. From: PV C2.

**EXT-03. No outside security test and no accessibility check by people** (High)  
Automated checks exist, but nobody outside has looked.  
Repair: X-10 and stage 5.  
Where: `docs/10-testing-operations.md:16-18`  
Tasks: S5-04, S5-05. From: PV H6, PV H8.

**EXT-04. Village and ward codes are provisional** (High)  
Keys for land use them, so replacing them later changes identities.  
Repair: X-07 before real listings, with a tool that rewrites the keys.  
Where: `apps/server/src/seed.ts:7-10`  
Tasks: S2-08, S5-07. From: PV H2.

## 8. The 54 features

The ten columns of votes are the complete reports, the own report and the part on documents. W works, P partly, S stub, M missing. "Now" is the result after reading the code again.

Result: 18 work, 32 partly, 2 are stubs, 2 are missing. "Works" means that the main road works, and the findings beside it are still open.

| No. | Feature | W | P | S | M | Now | Findings | Tasks | Complete after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | Sign-in by phone, email as the second way | 6 | 3 |  | 1 | Partly | ACC-01, ACC-02, ACC-03 | S2-15, S2-19, S2-20, S3-02, S3-15 | Stage 3 |
| A2 | Identity check |  | 9 | 1 |  | Partly | ADM-20, LST-05, LST-06, PRV-01, EXT-01 | S2-04, S2-20, S2-30, S2-31, S3-01, S3-02, S3-07, S6-11 | Stage 6 |
| A3 | Check of the right to sell | 7 | 3 |  |  | Partly | ADM-10, ADM-11, LST-10, MED-01 | S2-04, S2-09, S2-13, S2-30, S2-31, S3-01, S3-07 | Stage 3 |
| A4 | Check of the RERA registration |  | 9 | 1 |  | Partly | LST-12, LST-25 | S2-09, S2-13, S2-31, S3-01 | Stage 3 |
| A5 | Dated badges with their limits | 8 | 2 |  |  | Works | LST-21, LST-05 | S2-20, S2-22, S2-25, S3-01, S3-02, S3-10 | Stage 3 |
| A6 | Consent, download and deletion | 3 | 7 |  |  | Partly | ACC-06, PRV-02, PRV-04, PRV-05, PRV-06, PRV-07 | S2-17, S2-18, S2-19, S2-21, S2-22, S3-02, S3-08, S3-15 | Stage 3 |
| A7 | Live video check | 1 | 7 | 2 |  | Stub | LST-01 | S2-09, S2-27, S3-01 | Stage 3 |
| B1 | Forms for every type | 10 |  |  |  | Works | LST-08, LST-27, LST-29 | S2-10, S3-01, S3-09, S6-03, S6-04 | Stage 6 |
| B2 | Photos, plans and papers | 8 | 2 |  |  | Partly | MED-01, MED-03, MED-04, MED-07 | S2-30, S2-31, S2-32, S3-05, S6-12 | Stage 6 |
| B3 | No double listings | 8 | 2 |  |  | Partly | LST-07, LST-08 | S2-12, S3-09 | Stage 3 |
| B4 | Question about availability | 9 | 1 |  |  | Partly | NOT-02, NOT-05 | S2-15, S2-17, S3-06 | Stage 3 |
| B5 | Kind of lister | 5 | 5 |  |  | Partly | LST-10, TRU-09 | S2-04, S2-09, S2-13, S2-25, S3-01, S3-10, S3-17 | Stage 3 |
| B6 | History of price and state | 10 |  |  |  | Works | PRV-21, SRC-10 | S1-11, S2-17 | Stage 2 |
| B7 | Report and correct a listing | 8 | 2 |  |  | Partly | ADM-08, LST-14, TRU-02 | S2-05, S2-07, S2-28, S3-01, S3-04, S3-06, S3-07, S3-10, S3-15 | Stage 3 |
| B8 | Full cost | 5 | 5 |  |  | Partly | LST-22 | S3-10 | Stage 3 |
| B9 | Visit by our staff | 4 | 6 |  |  | Partly | LST-34 | S2-07 | Stage 2 |
| B10 | Video, 360, models and tours | 8 | 2 |  |  | Partly | MED-04, MED-05, WEB-04 | S2-16, S2-30, S2-32, S3-16, S6-12 | Stage 6 |
| B11 | RERA number for projects | 8 | 2 |  |  | Partly | LST-12, LST-25, WEB-09 | S2-09, S2-12, S2-13, S2-31, S3-01, S3-09, S3-17 | Stage 3 |
| B12 | Pin, address and price fit together | 3 | 7 |  |  | Partly | LST-02, LST-09, PRV-09 | S2-09, S2-10, S2-12, S3-01, S3-09, S3-17 | Stage 3 |
| B13 | One page for each property | 10 |  |  |  | Works | LST-07, LST-17 | S2-12, S2-14, S3-10 | Stage 3 |
| B14 | Rent details | 10 |  |  |  | Works | LST-02 | S2-09, S2-10, S3-01 | Stage 3 |
| B15 | Three-dimensional scans |  |  |  | 10 | Missing | - | S7-08 | Stage 7 |
| D1 | Survey number, boundary and land facts | 3 | 7 |  |  | Works | LST-26, LST-28 | S2-12, S3-09 | Stage 3 |
| D2 | List of papers | 8 | 2 |  |  | Works | ADM-10, PRV-13 | S2-04, S2-31, S3-01, S3-07 | Stage 3 |
| D3 | Notice for buyers of farmland | 5 | 4 |  | 1 | Partly | LAW-02, LAW-03 | S5-06 | Stage 5 |
| D4 | Overlaps and small plots | 6 | 4 |  |  | Works | LST-16 | S2-09, S3-17 | Stage 3 |
| D5 | Lawyers and surveyors | 5 | 2 | 3 |  | Stub | TRU-07 | S2-29, S3-06, S3-08 | Stage 3 |
| D6 | Land record from a source |  | 5 | 2 | 3 | Partly | PRV-11 | S2-22, S7-04 | Stage 7 |
| D7 | Rules for each state | 9 | 1 |  |  | Works | ADM-19, LST-33, LST-36 | S1-12, S2-08, S2-09, S3-08 | Stage 3 |
| E1 | Exact filters | 10 |  |  |  | Works | SRC-06, SRC-07 | S2-33, S3-11, S6-02 | Stage 6 |
| E2 | Map and drawing | 6 | 4 |  |  | Partly | SRC-03, SRC-08, WEB-03, MAP-01 | S2-33, S3-11, S3-13 | Stage 3 |
| E3 | Saved searches and alerts | 8 | 2 |  |  | Partly | SRC-09, PRV-06 | S2-17, S2-21, S3-02, S6-09 | Stage 6 |
| E4 | Labelled adverts and a published order | 7 | 3 |  |  | Partly | SRC-04, PAY-03 | S2-33, S4-12, S7-05 | Stage 7 |
| E5 | Distances | 2 | 7 | 1 |  | Partly | SRC-16, PRV-11 | S2-08, S2-22, S3-10, S6-13 | Stage 6 |
| E6 | Comparison | 10 |  |  |  | Works | SRC-14, PRV-10 | S2-12, S2-22, S3-06, S3-10, S3-17 | Stage 3 |
| E7 | Price trends | 9 | 1 |  |  | Works | SRC-10, SRC-11 | S2-08, S2-17, S3-17, S7-07 | Stage 7 |
| F1 | Chat with files | 10 |  |  |  | Works | CHT-14, MED-02 | S2-26, S2-30, S3-04, S3-05, S3-06 | Stage 3 |
| F2 | Voice call | 7 | 3 |  |  | Partly | CHT-01, CHT-02, CHT-03, CHT-09, CHT-10 | S2-17, S2-24, S3-03, S3-12 | Stage 3 |
| F3 | Permission for calls | 9 | 1 |  |  | Works | CHT-01 | S2-24 | Stage 2 |
| F4 | Block, report, quiet hours and limits | 7 | 3 |  |  | Partly | CHT-01, CHT-12, ADM-06, TRU-01 | S1-13, S2-02, S2-15, S2-16, S2-24, S2-28, S3-15 | Stage 3 |
| F5 | Warnings in chat | 9 | 1 |  |  | Works | ADM-06, PRV-17 | S1-13, S2-02, S2-11, S2-24, S3-04, S3-17 | Stage 3 |
| F6 | Visits | 6 | 4 |  |  | Partly | CHT-04, CHT-05, CHT-06 | S2-25, S3-04 | Stage 3 |
| F7 | Video call | 8 | 2 |  |  | Partly | CHT-02, CHT-03, CHT-09 | S2-17, S2-24, S3-03, S3-12 | Stage 3 |
| F8 | Calls without showing a number |  |  |  | 10 | Missing | EXT-02 | S7-03 | Stage 7 |
| F9 | Recording when both agree | 2 | 7 | 1 |  | Works | - | S2-24 | Stage 2 |
| G1 | Fee for the platform | 1 | 8 | 1 |  | Partly | PAY-01, PAY-02 | S7-02 | Stage 7 |
| G2 | Refund by itself | 1 | 8 | 1 |  | Partly | PAY-01, PAY-04 | S7-02 | Stage 7 |
| G3 | Easy to cancel | 7 | 3 |  |  | Works | - | S7-02 | Stage 7 |
| G4 | Tickets with deadlines | 3 | 7 |  |  | Partly | TRU-02, TRU-06 | S2-28, S3-04, S3-06, S3-15 | Stage 3 |
| G5 | Reviews after visits | 4 | 6 |  |  | Partly | CHT-04, ADM-09, LST-20 | S2-05, S2-09, S2-11, S2-20, S2-25, S2-28, S3-04, S3-07 | Stage 3 |
| G6 | Queue of fraud signals | 4 | 6 |  |  | Partly | TRU-05, LST-25 | S2-13, S2-17, S2-31, S3-01, S6-14 | Stage 6 |
| G7 | Audit log | 9 | 1 |  |  | Works | ADM-13, ADM-14 | S2-02, S2-03, S2-06 | Stage 2 |
| G8 | Public trust report | 5 | 5 |  |  | Partly | TRU-04 | S2-17, S3-15 | Stage 3 |
| G9 | Adverts | 2 | 8 |  |  | Partly | PAY-03, PAY-04 | S7-02, S7-05 | Stage 7 |

## 9. Work that depends on others

Start these now. None of them can be made faster with code.

| No. | What | Who | Needed by | Without it |
| --- | --- | --- | --- | --- |
| X-01 | Hosting in India: two zones, PostgreSQL 18 with standby, object storage, edge with firewall, second region, domain | Owner, technical lead | S5-01 | Nothing can open. Development and staging can run on one server |
| X-02 | SMS sender: registered company, sender name, a template for each notice in Hindi and English | Owner | S5-02 | Sign-in by email only |
| X-03 | Email domain with its records, keys for browser notices, a relay server for calls, ClamAV | Technical lead | S5-01 | Calls fail on some networks, email lands in spam |
| X-04 | Lawyer: privacy notice, terms, complaints and ranking policy in both languages, duties as an online marketplace from 1 January 2027, periods for data, edited pictures, rent papers. Also: may a private company keep a masked Aadhaar copy, and must it register with UIDAI for that (section 9.2) | Lawyer | S5-06, S7-06 | No opening |
| X-05 | Reviewed rules for Chhattisgarh: deposit, small plots, farmland, tribal land, stamp duty, registration, RERA duties of the site | Lawyer | S5-06, S7-09 | No listing can go live |
| X-06 | Licensed identity supplier with contract and place of processing | Owner | S6-11 | People check cards, which limits the number of new sellers |
| X-07 | Official codes and positions of villages and wards, landmarks with a licence | Owner, lawyer | S5-07, S6-13, S7-09 | Provisional codes must be replaced later, with a risk for land keys |
| X-08 | Telephone supplier for calls without showing numbers | Owner | S7-03 | Calls only inside the site |
| X-09 | Payment company, tax number, account for refunds | Owner, finance | S7-02 | The site stays free |
| X-10 | Outside security test, and an accessibility check by people | Owner | S5-04, S5-05 | No opening |
| X-11 | Named people: grievance, privacy and security officers, two administrators, two reviewers, one person who visits land, person on call and deputy | Owner | S5-02, S7-09 | Duties by law have no name |
| X-12 | Company, name and trademark check | Owner, lawyer | S5-06 | The name may have to change after opening |
| X-13 | Sources for land records, registered prices and RERA registers, with permission | Owner, lawyer | S6-11, S7-04, S7-07 | Staff type records by hand |
| X-14 | First 100 real listings, five offices as partners, people for the pilot | Owner | S5-07, S7-09 | The site opens empty |
| X-15 | Map supplier: a trial key at once, then a contract with the answers of section 9.1 in writing | Owner, technical lead | S3-13 | The present free map can be used on staging only |

Registration of the SMS sender and its templates needs the company and the final texts. So X-12 and the notice texts of S1-12 come first.

### 9.1 The map supplier

Decided: a paid map. Recommended: try Mappls first and keep Google Maps as the second choice. The file `map-supplier.ts` makes a later change small. Facts were read on 25 December 2026.

| Question | Mappls (MapmyIndia) | Google Maps |
| --- | --- | --- |
| Drawing of areas and land boundaries | [Part of its web library](https://about.mappls.com/api/web-sdk/vector-map-example/Polygon/mappls-draw-polygon) | [Its drawing library ended in May 2026](https://developers.google.com/maps/deprecations). Google points to a separate one, Terra Draw |
| Price | On request | [Price list for India](https://developers.google.com/maps/billing-and-pricing/pricing-india): 70,000 map loads a month free, then 2.10 US dollars for 1,000 |
| Official border of India | Said by [another map seller](https://maps.guru/blog/india-map-boundary-compliance), not confirmed by an official page | Depends on region settings. Not confirmed |
| Limits in the terms | To be read in the contract | [No content made from the map, no use beside another map](https://cloud.google.com/maps-platform/terms), and [coordinates kept for 30 days at most](https://cloud.google.com/maps-platform/terms/maps-service-terms) |

The third limit matters here: sellers draw the boundary of their land on the map, and we store it. Google's terms forbid tracing some things from its satellite picture. Whether a plot falls under this must be answered in writing before Google is chosen.

Ask each supplier in writing: Is the border that of the Survey of India at each zoom? May users draw and may we store boundaries and pins? What do 100,000 and 1,000,000 loads a month cost? Where is data processed? Does the library work with a keyboard and in Hindi?

### 9.2 Masked Aadhaar

Decided: a masked card is accepted, a full number is refused and deleted. The law is moving here, and the sources do not agree. Rules of December 2025 brought a [registration for offline checks](https://www.biometricupdate.com/202512/india-to-ban-aadhaar-photocopying-as-uidai-moves-to-regulate-private-sector-verification), and reports speak of a ban on photocopies, while [one supplier of such software](https://www.extrieve.com/blog/kyc-and-compliance/aadhaar-masking-at-capture-offline-verification/) says that the ban did not enter the final text. No official text was read for this plan. So the lawyer answers before the first real card is uploaded (X-04). Until then another card is asked for, and the setting for masked Aadhaar cards stays off in production.

## 10. Rivals and roadmap

What rivals say about themselves was read from their pages and app descriptions by the reviews. It is advertising, not a test. Check a claim again before building on it.

### 10.1 Must have

| Gap | What people get elsewhere | Our answer |
| --- | --- | --- |
| Search by words, city and landmark | [99acres](https://play.google.com/store/apps/details?hl=en_IN&id=com.nnacres.app) names landmark search and more than 600 cities | S2-08, S4-02 |
| Sign-in by phone, news by SMS or messenger | All five large portals | X-02, S2-15 |
| Pages for "flats in X" that search engines show | [99acres](https://www.99acres.com/), [Magicbricks](https://www.magicbricks.com/), [Housing.com](https://housing.com/) | S4-06 |
| More filters: exact bedrooms, furnishing, floor, age, facing, ready or not | All five | S6-02 |
| Something to install, with notices | Apps of [Magicbricks](https://apps.apple.com/in/app/magicbricks-property-search/id486328406), [Housing.com](https://apps.apple.com/in/app/housing-buy-rent-sell-pay/id967257660), [Square Yards](https://apps.apple.com/in/app/square-yards-buy-rent-invest/id1093755061), [NoBroker](https://www.nobroker.in/apps/) | S6-08 |
| Projects with unit types, plans, prices and state of work | Magicbricks, 99acres, Square Yards | S6-03 |
| Tools for offices: teams, import, leads | Seller plans of [99acres](https://www.99acres.com/do/buyourservices) | S6-05 to S6-07 |
| Quick publishing | Free posting in minutes | S2-09 and S6-11: simple cases without a person. The time is shown to the seller |
| Enough listings | Millions | X-14, S5-07, and one city at a time |

### 10.2 Useful

| Gap | Elsewhere | Our answer |
| --- | --- | --- |
| Facts for shops and offices | [JLL](https://www.jll.com/en-in/insights/market-dynamics/india-office), [CBRE](https://www.cbre.co.in/insights) | S6-04 |
| Price drop, similar homes, recently seen, good shared links | Most portals | S6-09 |
| Reviews of a locality | [99acres](https://www.99acres.com/real-estate-insights-irffid) | S6-10 |
| Registered prices | [99acres](https://www.99acres.com/property-rates-and-price-trends-prffid), [Square Yards](https://www.squareyards.com/) | S7-07 |
| Rent agreement and receipt | [NoBroker](https://www.nobroker.in/rental-agreement) | S7-06 |
| Rooms, hostels, flat sharing | Housing.com, NoBroker, 99acres | S7-06 |
| Travel time | Square Yards, Housing.com | S6-13 |
| Land units of other states | Rare | S7-09 |

### 10.3 Not worth copying

- Selling a buyer's number to many brokers, or asking buyers to pay for contact, as in the [plans of NoBroker](https://www.nobroker.in/commercial/owner/plans).
- Packages with a "sure deal". [Public reviews](https://dk.trustpilot.com/review/magicbricks.com) show what follows.
- Results where payment changes the order without saying so.
- "100% verified", "clear title", or a price "98% right".
- Loans, interiors and moving sold beside the results. [Housing.com closed its services arm in 2025](https://aimgroup.com/2025/11/07/rea-indias-housing-com-to-shut-down-allied-services-vertical-housing-edge/).
- Copying texts, pictures or ratings from other portals.

### 10.4 Our advantages, and what each still needs

| Advantage | Not true until |
| --- | --- |
| One page for each property with all sellers | S2-12, S2-14 |
| Dated proof with limits | S2-04, S2-09 |
| Free contact without a phone number | S2-15, S2-24 |
| Land: khasra, boundary, overlap, papers, video check | S2-27, S3-01 |
| Complaints with deadlines, appeal to another person, public trust report | S2-02, S2-17, S2-28 |
| Hindi equal to English | S3-14, S3-18, X-04 |
| Order that nobody can buy, and that is published | S2-33, S4-12 |

## 11. Data changes, release and way back

There is no real data today. This is the cheapest moment for changes in the database, so stage 2 comes before the first real listing.

**Order of a release, from stage 4 on**

1. Checks green, note written, switches off.
2. Backup, and a test of the migration on a fresh copy of production.
3. Migration. It only adds, so the running program is not disturbed.
4. API and worker on the first server, short test, then the second one.
5. Site.
6. Watch the figures for 30 minutes. Turn on the switch for 5% of accounts, then for all.
7. If a figure leaves its target: switch off, or `roll-back.sh`. The database is not taken back.

**Changes that need a careful step if real data exists by then**

| Change | Step |
| --- | --- |
| Fingerprints of decisions (S2-09) | Count first how many live offers would change. Fill in the present facts for decisions younger than the last change of the offer. All others go to a reviewer before the switch |
| End dates of checks (S2-04) | Two years from the day of the check, but at least 60 days from today, with a notice |
| Consent for alerts (S2-17) | Ask once in the account. Send nothing without an answer |
| Deletion (S2-18) | Dry run, then one table at a time, smallest risk first. Backup before the first run |
| Identity cards that are already stored (S2-30) | Look through all files once. Delete those with a full Aadhaar number and ask for a masked copy or another card |
| Official place codes (S2-08) | Test run, list of clashes, second person, then build the keys again |
| Files to shared storage (S4-08) | Copy, compare each hash, read from both, then switch |
| Row rules (S4-05) | One table at a time, with the ready script to turn one off |
| Exact place (S2-12) | Ask every seller once. Without a yes the page shows only the locality after 14 days |

## 12. Tests, gates and opening list

### 12.1 Kinds of tests

| Kind | What it proves | Where | Runs |
| --- | --- | --- | --- |
| Rule tests of the database | Rules hold without the program | `database/tests/` | Each change |
| Server tests on a real database | Behaviour, rights, errors | `apps/server/test/` | Each change |
| Real switches | Passkey for staff, reading of pictures | `real-switches.test.ts` | Each change |
| Table tests | Every route, table and account state has an entry | request gate, retention, row rules, download | Each change |
| Crash tests | Nothing lost or doubled | `crash.test.ts` | Each change |
| Browser tests | Eight journeys, phone, Hindi, keyboard, page policy | `apps/web/e2e/` | Each change |
| Picture test of the map | The official border | `map.spec.ts` | Each change |
| Load | Targets of section 3.8 | `load/` | Small each night, full before a gate |
| Restore and failover | Loss and time | `docs/21-drills.md` | Each three months |
| People | Security, accessibility, phones | S5-04, S5-05 | Before opening, then each year |

### 12.2 Gates

| Gate | True when |
| --- | --- |
| G0 | The checks run by themselves and block a red change. Example settings start. The decisions "before stage 1" are taken |
| G1 | Behaviour is unchanged: same routes, same test names, same pictures. Migration 009 runs from empty and from 008. Shared lists are complete |
| G2 | All findings of the server with Critical or High are closed by a named test. The path from an empty database to a live plot runs with real switches |
| G3 | The eight journeys pass three times in a row, in Hindi on a phone. No page of the site promises something without a test. This is the release candidate |
| G4 | Targets of section 3.8 met on servers like the real ones. Row rules on. Release and way back practised. Documents true |
| G5 | Section 12.4 is signed. Raipur is open |
| G6 | One month inside the targets with growth features on. Three offices use teams and import |

### 12.3 Targets for the pilot

First values. Look at them after two weeks.

| Measure | Target |
| --- | --- |
| Sign-in finished after asking for a code | 95 of 100 |
| SMS delivered within one minute | 97 of 100 |
| Listing form finished after the first step | 60 of 100 |
| Time from sending to publishing, middle value | Homes one working day, land five, because of the visit |
| Enquiries with an answer within 24 hours | 70 of 100 |
| Confirmed visits that took place | 70 of 100 |
| Wrong fact found in a sample | Fewer than 5 of 100 listings |
| Complaints answered in time | All |
| Private data shown to the wrong person | None |
| Requests with a server fault | Fewer than 1 in 1,000 |
| Work of a reviewer for one listing | Measured, then a target |

### 12.4 Opening list

- [ ] G4 passed, and no Critical or High finding is open, also from the outside tests.
- [ ] Final legal texts in both languages, with company and officers. The build for production refuses drafts.
- [ ] Rules of Chhattisgarh entered by two administrators and signed by the lawyer.
- [ ] Every notice went out once by its real supplier.
- [ ] Two administrators and two reviewers with two passkeys each.
- [ ] Restore and failover done by two different people in the last month.
- [ ] A person on call for the first four weeks, with a deputy.
- [ ] Data incident practised, with the six-hour and the 72-hour report.
- [ ] 100 checked listings, and the pilot targets met for two weeks.
- [ ] Fees and adverts are off.
- [ ] The map supplier has confirmed the official border in writing, and its picture test is green.
- [ ] The lawyer has answered on masked Aadhaar cards. Without an answer the setting stays off.
- [ ] Supplier list complete and linked from the privacy notice.
- [ ] Switch for new accounts and `roll-back.sh` tried.

## 13. Risks

| Risk | First sign | Answer |
| --- | --- | --- |
| Too few listings | Fewer than five results in most localities | One city. Hand-made supply (X-14). Offices early (S6-05) |
| Checking costs more than expected | Waiting time grows each week | Measure in S5-07. Levels of checks (S6-11). Never weaken a check without saying so on the badge |
| Strict checks drive sellers away | They stop at the paper step | Say the time and the reason first. Allow a draft without papers |
| Registration of SMS takes long | No answer in the third week | Start now. Open by email only for the pilot |
| The lawyer changes a rule late | New question after S1-11 | Rules are data. Only new kinds of rules need code |
| The split of stage 1 stops all other work | Open branches older than a week | Freeze features during stage 1, and merge each split on the day it is ready |
| S2-09 and S2-12 become the narrow place | Many tasks wait | Two people on each, parts merged behind a switch |
| Land waits for staff visits | More than ten plots wait | Video call first. Group visits by area. If needed the rule set asks for one of the two |
| A person is harmed or annoyed because the exact home is public | First complaint about an exact pin | Seller's yes, take the pin down on request, look again at D-02 in the pilot |
| Aadhaar rules forbid copies, even masked ones | Answer of the lawyer, new UIDAI text | A setting turns them off. All other cards still work. X-06 replaces copies later |
| Row rules break a query in production | Empty lists | The task runs alone. A script turns one table off |
| Hidden costs of pictures and maps | Traffic grows faster than visits | Limits, sizes, edge storage. Maps load only when seen, with an alarm at 70% of the budget |
| A person with staff rights misuses them | Many openings in one hour | Case, claim, alarm, second person, review of access |
| New law in 2027 | Dates of 1 January and 13 May 2027 | X-04 now. The changes are mostly texts, periods and a yearly audit |
| The plan and the code drift apart | A changed file outside its task | The check in S0-03 and the notes for S4-12 |

## 14. Decisions for the owner

### 14.1 Taken on 25 December 2026

| No. | Question | Decision | What follows | Tasks |
| --- | --- | --- | --- | --- |
| D-01 | What may a restricted account do? | Read, answer, appeal, download, delete. Live offers pause | As planned | S1-13, S2-02 |
| D-02 | Does everybody see the exact pin of a home? | Yes, for every kind of property | The seller agrees before sending. The pin goes with the last approved offer | S2-12, S2-22, S3-09, S3-10 |
| D-04 | When does a visit count? | Both say yes, or no objection for 72 hours | As planned | S2-25 |
| D-06 | What about Aadhaar cards? | A masked card is accepted. A full number is refused and deleted | Off in production until the lawyer has answered (section 9.2) | S2-30, S2-31, S3-01, S5-06 |
| D-07 | How is land checked live? | By video call and by a staff visit, both | The call comes first. The rule set of a state can ask for one of the two | S2-07, S2-09, S2-27, S3-01, S3-07 |
| D-08 | What goes out by SMS or email without asking? | First enquiry, availability, visits, pause, security, legal. A sign-in only on a new device | As planned | S1-12, S2-15 |
| D-12 | Do checks run on each change? | Yes | Uses machine minutes at GitHub | S0-03 |
| D-15 | Which map? | A paid one from the start: Mappls first, Google Maps as the second choice | Trial and questions of section 9.1 before S3-13 | S0-05, S3-13, S4-01 |

### 14.2 Still open

The plan is built on the recommended answers. Another answer changes the tasks in the last column.

| No. | Question | Recommended | Other way | Needed | Tasks |
| --- | --- | --- | --- | --- | --- |
| D-03 | Must a buyer show an identity card for calls and visits? | Seller always. Buyer by phone only, unless the seller asks for more. Measure in the pilot | Both, as today | before stage 2 | S2-24, S2-25 |
| D-05 | How long does each kind of data stay? | Table 3.7, confirmed by the lawyer | Longer for all | before stage 2 | S2-18 |
| D-09 | When do fees start? | Not before S7-02, and never for contact or for a better place | Fees from the opening | before stage 7 | S7-02, S7-05 |
| D-10 | How are results ordered? | One published formula with weights from the code. No influence of payment | Newest first | before stage 2 | S2-33, S4-12 |
| D-11 | Where does the pilot run? | On the final form with two servers, after G4 | After G3 on one server with a copy elsewhere, at most 50 invited people and no papers | before stage 4 | S4-07, S5-01 |
| D-13 | What happens with phone numbers in chat? | Warning, no blocking, honest text | Hide them until a visit | before stage 2 | S2-11, S3-04 |
| D-14 | Is the name final? | Check company and trademark first | Open under a working name | before stage 5 | S3-17, S5-06 |
| D-16 | An app for the shops? | No. A site that can be installed, looked at again after G6 | Own apps from stage 6 | before stage 6 | S6-08 |

## 15. Where each report finding went

Each line gives the number in the report and its place in the register. "Section 2.2" means that the claim was checked and not carried over.

**RC, `report_claude.md`** (65)  
C1: ADM-01; C2: LST-01; H1: ADM-06; H2: LST-02; H3: LST-03; H4: MED-01; H5: ADM-08; H6: NOT-02; H7: ADM-02; H8: ADM-03; H9: LST-04, MED-07; H10: ADM-09; H11: LST-07; H12: LST-08; H13: CHT-02; M1: ACC-03; M2: ACC-04; M3: CHT-06; M4: LST-20; M5: LST-15; M6: ADM-04; M7: ADM-10; M8: ADM-11; M9: ADM-07; M10: SCA-03; M11: MED-03; M12: OPS-02; M13: MED-02; M14: NOT-03; M15: NOT-04; M16: SRC-09, NOT-05; M17: LST-14; M18: CHT-04; M19: LST-17; M20: CHT-03; M21: MED-04; M22: SRC-03; M23: LST-09; M24: TRU-07; M25: TRU-08; M26: LST-12, LST-25; M27: CHT-14; M28: PRV-02; M29: PRV-13; M30: PRV-06; M31: TRU-03; M32: SEO-01; L1: SRC-14; L2: WEB-02; L3: ACC-07; L4: SRC-06; L5: SCA-05; L6: MED-13; L7: LST-17; L8: TRU-03; L9: ADM-12; L10: CHT-11; L11: LST-18; L12: LST-32; L13: SCA-04; L14: SCA-01; L15: OPS-04; L16: OPS-09; L17: NOT-09; L18: NOT-08.

**R01, `report-01.md`** (49 and 2 from the text)  
F-01: PRV-01; F-02: PRV-02; F-03: ADM-04; F-04: LST-05; F-05: CHT-01; F-06: LST-09; F-07: NOT-01; F-08: LST-06; F-09: ADM-06; F-10: PAY-01; F-11: LST-11; F-12: PRV-04, PRV-05; F-13: PRV-03; F-14: LST-23; F-15: LST-21; F-16: LST-22; F-17: PRV-09; F-18: CHT-03; F-19: SRC-03; F-20: SRC-04; F-21: SRC-10; F-22: SRC-09; F-23: OPS-03; F-24: LST-02; F-25: TRU-01; F-26: PAY-02; F-27: ADM-09; F-28: LAW-01; F-29: PRV-06, PRV-07; F-30: TRU-03; F-31: TRU-05; F-32: NOT-04; F-33: LST-24; F-34: NOT-07; F-35: WEB-01; F-36: SCA-03, SCA-05; F-37: PAY-03; F-38: OPS-04, DOC-01; F-39: WEB-09; F-40: WEB-02, SEO-01; F-41: MED-04; F-42: PRV-17; F-43: WEB-10; F-44: WEB-08; F-45: SEO-01; F-46: WEB-06; F-47: ADM-13; F-48: PRV-15; F-49: OPS-02; E1: SRC-01; E11: SRC-16.

**R02, `report-02.md`** (27)  
H1: NOT-01; H2: ADM-04; H3: ADM-06; H4: PRV-02; H5: LST-04; M1: NOT-02; M2: PRV-06; M3: SCA-02, SCA-03; M4: PRV-03; M5: LST-09, LST-26; M6: LST-22; M7: LST-34; M8: DOC-01; M9: PAY-01; M10: SCA-01; M11: PRV-05, TRU-02; M12: LAW-01; L1: OPS-06; L2: SRC-09; L3: CHT-09; L4: LST-17; L5: LST-16; L6: PRV-14; L7: SRC-04, DOC-01; L8: MED-04; L9: CHT-11; L10: DOC-01.

**R03, `report-03.md`** (29)  
H-01: NOT-01; H-02: PRV-07, LAW-01; H-03: PAY-01; H-04: LST-03, LST-04; M-01: LST-13; M-02: SRC-03; M-03: SEO-01; M-04: SRC-01; M-05: TRU-02; M-06: LST-14; M-07: NOT-03, NOT-04; M-08: TRU-04; M-09: MED-05; M-10: SRC-04; M-11: TRU-08; L-01: ADM-07; L-02: CHT-10; L-03: PRV-11; L-04: LST-30; L-05: SRC-09; L-06: SRC-07; L-07: PRV-14; L-08: NOT-08; L-09: NOT-09; L-10: WEB-11; L-11: ADM-14; L-12: MED-05; L-13: PRV-19; L-14: SCA-05.

**R04, `report-04-msg_transcript.md`** (38 and 10 from the text)  
H-1: PRV-10; H-2: LST-04; M-1: PRV-06; M-2: CHT-04; M-3: ADM-05; M-4: ADM-20; M-5: LST-10; M-6: LST-09; M-7: SCA-03; M-8: SRC-04; M-9: DOC-01; M-10: PRV-01; M-11: PAY-01; M-12: NOT-01; M-13: LAW-01; M-14: TRU-07; M-15: NOT-13; M-16: PRV-02; L-1: ACC-11; L-2: ADM-06; L-3: SRC-10; L-4: section 2.2; L-5: PRV-02; L-6: ACC-07; L-7: LST-36; L-8: LST-20; L-9: section 2.2; L-10: TRU-07; L-11: SRC-03; L-12: CHT-15; L-13: NOT-13; L-14: PAY-04; L-15: PAY-03; L-16: section 2.2; L-17: section 2.2; L-18: SRC-17; L-19: section 2.2; L-20: section 2.2; F-16: LST-02; F-22: LST-29; F-25: PRV-04; F-26: WEB-02; F-28: SEO-01; F-29: ACC-12, TRU-06; F-30: LST-34; F-33: ADM-19; N1: MED-14; N2: PRV-21.

**R05, `report-05.md`** (27 and 2 from the text)  
B-01: ADM-04, ADM-05; B-02: PRV-10; B-03: PRV-08, SCA-03; B-04: CHT-04; B-05: ADM-06; B-06: ACC-02; B-07: MED-03; B-08: PAY-02; B-09: MAP-01; B-10: TRU-08; B-11: CHT-10; B-12: LST-30, NOT-01; B-13: CHT-12; B-14: LST-35; B-15: PRV-02; B-16: ACC-05; B-17: LST-15; B-18: TRU-06; B-19: LST-20; B-20: SCA-01; B-21: NOT-04; B-22: SRC-11; B-23: PRV-02; B-24: LST-02; B-25: LST-34; B-26: NOT-08; B-27: OPS-05; D4: PRV-12; D5: PRV-19.

**R06, `report-06-msg_transcript.md`** (42 and 1 from the text)  
F-01: LST-09; F-02: ADM-01; F-03: LAW-01; F-04: LST-04; F-05: PRV-10; F-06: LST-05; F-07: MED-10; F-08: PRV-02; F-09: LST-33; F-10: LST-14; F-11: ADM-06; F-12: LST-03; F-13: ADM-04; F-14: ADM-15; F-15: LST-16; F-16: MAP-01; F-17: PRV-06; F-18: NOT-01; F-19: NOT-03; F-20: PAY-03; F-21: SRC-10; F-22: PRV-12; F-23: SCA-04; F-24: SRC-04; F-25: OPS-03; F-26: PAY-02; F-27: SCA-01; F-28: ACC-02; F-29: DOC-01; F-30: SRC-01; F-31: ADM-09; F-32: ACC-11; F-33: NOT-04; F-34: SRC-06; F-35: SEO-01; F-36: SRC-04; F-37: SRC-08; F-38: ADM-18; F-39: TRU-09; F-40: MED-12; F-41: LST-30; F-42: PRV-04; N1: WEB-12.

**R07, `report-07.md`** (30 and 1 from the text)  
B-01: LST-05; B-02: NOT-01; B-03: PRV-06; B-04: CHT-04; B-05: LST-04; B-06: PAY-01; B-07: PAY-02; B-08: SRC-04; B-09: PAY-03; B-10: NOT-05; B-11: CHT-12; B-12: LST-30; B-13: OPS-04; B-14: SCA-05; B-15: PRV-14; B-16: PRV-15; B-17: PAY-04; B-18: LST-14; B-19: TRU-07; B-20: LST-10; B-21: PRV-02; B-22: LST-09; B-23: MED-04, MED-08; B-24: SCA-03; B-25: PRV-12; B-26: TRU-04; B-27: PRV-04; B-28: NOT-03; B-29: LST-37, TRU-09, NOT-10; B-30: MAP-01; D5: PRV-18.

**R08, `report-08.md`** (38)  
H1: OPS-01; H2: NOT-01; H3: SRC-01, SRC-02; H4: ADM-15, TRU-08; H5: PRV-03; H6: MAP-01; H7: SRC-04; M1: ADM-06; M2: LST-10; M3: PRV-06; M4: LST-09; M5: PRV-08; M6: CHT-07; M7: LST-14; M8: LST-12; M9: SRC-10; M10: PAY-03; M11: PRV-04; M12: SCA-03; M13: PAY-01; M14: TRU-07; M15: LST-01; M16: ACC-02; M17: WEB-01; M18: OPS-04, DOC-01; M19: LST-16; M20: ADM-07; L1: MED-09; L2: WEB-02; L3: OPS-06; L4: CHT-11; L5: LST-17; L6: LST-32; L7: LST-31; L8: SRC-15; L9: SCA-05; L10: CHT-09; L11: ACC-10.

**R09, `report-09.md`** (39)  
F-01: NOT-01; F-02: SRC-01; F-03: LST-03; F-04: LST-19; F-05: CHT-04; F-06: MED-01; F-07: PAY-03; F-08: SRC-04; F-09: SCA-03; F-10: ADM-05; F-11: ACC-06; F-12: TRU-04; F-13: LST-31; F-14: PAY-01; F-15: ADM-15; F-16: LST-01; F-17: PRV-04; F-18: NOT-04; F-19: SCA-05; F-20: PRV-16; F-21: MAP-01; F-22: ACC-08; F-23: ACC-09; F-24: CHT-08; F-25: PRV-03; F-26: OPS-06; F-27: OPS-02; F-28: LST-34; F-29: ADM-16; F-30: ADM-17; F-31: SRC-11; F-32: OPS-07; F-33: DOC-01; F-34: LST-20; F-35: PAY-01; F-36: ADM-12; F-37: NOT-11; F-38: SEO-01; F-39: SEO-01.

**R10, `report-10.md`** (38)  
C1: SCA-01; C2: SCA-02; C3: NOT-03, NOT-12; C4: MED-05; C5: MED-06; H1: SCA-04; H2: ACC-03; H3: ACC-01; H4: NOT-06; H5: SCA-09; H6: PRV-04; H7: MAP-01; H8: ADM-06; M1: CHT-05; M2: SCA-06; M3: SRC-04; M4: SRC-13; M5: LST-30; M6: SRC-08; M7: OPS-03; M8: MAP-01; M9: NOT-03; M10: ADM-12; M11: SEO-01; M12: SCA-07; M13: MED-13; M14: SCA-08; M15: PRV-03; L1: OPS-06; L2: OPS-10; L3: DOC-01; L4: OPS-08; L5: OPS-07; L6: ACC-04; L7: PRV-11; L8: CHT-07; L9: MED-11; L10: NOT-04.

**PF, `parts, flint`** (25)  
1: SRC-04; 2: section 2.2; 3: SRC-05; 4: section 2.2; 5: SCA-03; 6: MED-03; 7: SCA-05; 8: SRC-08; 9: SRC-15; 10: SRC-11; 11: SRC-16; 12: section 2.2; 13: SRC-05; 14: section 2.2; 15: OPS-02; 16: LST-28; 17: LST-29; 18: MED-10; 19: section 2.2; 20: PRV-11; 21: section 2.2; 22: ACC-11; 23: SRC-12; 24: SRC-08; 25: section 2.2.

**PI, `parts, iceman`** (22)  
1: WEB-03; 2: SEO-01; 3: WEB-03; 4: SRC-06; 5: LST-27; 6: PRV-12; 7: CHT-13; 8: WEB-05; 9: WEB-04; 10: WEB-04; 11: SEO-01; 12: SRC-08; 13: WEB-02; 14: WEB-07; 15: WEB-06; 16: section 2.2; 17: section 2.2; 18: WEB-07; 19: section 2.2; 20: SEO-01; 21: PRV-12; 22: SRC-14.

**PP, `parts, pickle`** (15)  
C1: OPS-04; C2: OPS-07; H1: MED-08, OPS-05; H2: SCA-10; H3: NOT-08; H4: OPS-05; M1: OPS-05; M2: OPS-05; M3: OPS-05; M4: OPS-05; M5: OPS-04; M6: OPS-05; M7: OPS-05; L1: OPS-05; L2: OPS-05.

**PV, `parts, vl`** (29)  
C1: ACC-01; C2: EXT-02; C3: OPS-11; C4: EXT-01; C5: PAY-01; C6: LAW-01; H1: LAW-02; H2: EXT-04; H3: MAP-01; H4: ACC-01; H5: OPS-11; H6: EXT-03; H7: SCA-02, SCA-10; H8: EXT-03; H9: TRU-10; H10: LAW-03; H11: PRV-20; M1: LAW-01; M2: LAW-03; M3: LAW-03; M4: LAW-03; M5: ACC-13; M6: LAW-03; M7: LAW-03; M8: WEB-11; M9: OPS-11; M10: LST-01; L1: LAW-04; L2: DOC-01.

## 16. Files with more than one task

Read each row from left to right. Two tasks in one row never run at the same moment, because each waits for the one before it.

229 files have more than one task. All others are touched once.

| File | Tasks, first to last |
| --- | --- |
| `apps/web/app/[lang]/locality/[id]/page.tsx` | S3-17, S4-03, S4-06, S6-10, S7-07 |
| `apps/web/app/[lang]/property/[id]/page.tsx` | S1-10, S3-10, S4-03, S4-06, S6-09 |
| `apps/server/package.json` | S0-05, S4-01, S6-01, S7-01 |
| `apps/server/src/db-types.ts` | S1-11, S4-01, S6-01, S7-01 |
| `apps/server/src/env.ts` | S0-05, S2-15, S4-08, S7-01 |
| `apps/server/src/errors.ts` | S1-12, S4-01, S6-01, S7-01 |
| `apps/server/src/modules/offers/create.ts` | S1-03, S2-12, S6-03, S6-04 |
| `apps/server/src/modules/search/filters.ts` | S1-06, S2-33, S4-02, S6-02 |
| `apps/server/src/modules/search/query.ts` | S1-06, S2-33, S4-02, S6-02 |
| `apps/server/src/modules/search/routes.ts` | S1-06, S2-33, S4-02, S7-05 |
| `apps/server/src/processing.ts` | S2-30, S2-32, S4-08, S6-12 |
| `apps/server/src/settings.ts` | S1-12, S4-01, S6-01, S7-01 |
| `apps/server/src/templates.ts` | S1-12, S4-01, S6-01, S7-01 |
| `apps/web/app/[lang]/list/list-form.tsx` | S3-09, S6-03, S6-04, S7-06 |
| `apps/web/app/[lang]/projects/page.tsx` | S3-17, S4-03, S4-06, S6-03 |
| `apps/web/app/[lang]/search/page.tsx` | S3-11, S4-02, S4-06, S6-02 |
| `apps/web/lib/text.ts` | S1-12, S4-01, S6-01, S7-01 |
| `apps/web/lib/types.ts` | S1-12, S4-01, S6-01, S7-01 |
| `pnpm-lock.yaml` | S0-05, S4-01, S6-01, S7-01 |
| `apps/server/src/app.ts` | S1-13, S6-01, S7-01 |
| `apps/server/src/clock.ts` | S1-07, S2-16, S4-02 |
| `apps/server/src/clock/alerts.ts` | S1-07, S2-17, S6-09 |
| `apps/server/src/clock/prices.ts` | S1-07, S2-17, S7-07 |
| `apps/server/src/clock/signals.ts` | S1-07, S2-17, S6-14 |
| `apps/server/src/db.ts` | S2-16, S4-07, S7-10 |
| `apps/server/src/http.ts` | S1-13, S4-13, S7-02 |
| `apps/server/src/media-formats.ts` | S2-30, S6-12, S7-08 |
| `apps/server/src/modules/commerce/campaigns.ts` | S1-05, S7-02, S7-05 |
| `apps/server/src/modules/conversations/calls.ts` | S1-02, S2-24, S7-03 |
| `apps/server/src/modules/media.ts` | S2-31, S2-32, S4-08 |
| `apps/server/src/modules/offers/list.ts` | S1-03, S2-26, S6-05 |
| `apps/server/src/modules/offers/shared.ts` | S1-03, S2-10, S6-05 |
| `apps/server/src/modules/properties.ts` | S2-22, S4-03, S6-09 |
| `apps/server/src/modules/search/searches.ts` | S1-06, S2-17, S6-09 |
| `apps/server/src/modules/staff/approvals.ts` | S1-01, S2-01, S2-02 |
| `apps/server/src/modules/staff/verifications.ts` | S1-01, S2-04, S6-11 |
| `apps/server/src/search-row.ts` | S4-02, S6-02, S7-10 |
| `apps/server/test/backup.test.ts` | S0-04, S2-18, S2-34 |
| `apps/server/test/make.ts` | S0-04, S2-09, S2-12 |
| `apps/web/app/[lang]/account/sections/settings/choices.tsx` | S1-08, S3-02, S6-08 |
| `apps/web/app/[lang]/account/sections/settings/identity.tsx` | S1-08, S3-02, S6-11 |
| `apps/web/app/[lang]/layout.tsx` | S3-12, S4-06, S6-08 |
| `apps/web/app/[lang]/prices/page.tsx` | S3-17, S4-03, S7-07 |
| `apps/web/app/[lang]/property/[id]/facts.tsx` | S1-10, S3-10, S6-04 |
| `apps/web/app/[lang]/property/[id]/land.tsx` | S1-10, S3-10, S7-04 |
| `apps/web/app/[lang]/search/parts.tsx` | S3-11, S4-02, S6-02 |
| `apps/web/app/[lang]/staff/queues/identity.tsx` | S1-09, S3-07, S6-11 |
| `apps/web/app/[lang]/staff/queues/signals.tsx` | S1-09, S3-07, S6-14 |
| `apps/web/components/gallery.tsx` | S3-16, S6-12, S7-08 |
| `apps/web/package.json` | S4-01, S6-01, S7-01 |
| `deploy/site.env.example` | S0-05, S2-15, S4-08 |
| `apps/server/src/backup.ts` | S2-34, S4-09 |
| `apps/server/src/clock/availability.ts` | S1-07, S2-17 |
| `apps/server/src/clock/calls.ts` | S1-07, S2-17 |
| `apps/server/src/clock/checks.ts` | S1-07, S2-18 |
| `apps/server/src/clock/complaints.ts` | S1-07, S2-28 |
| `apps/server/src/clock/deletions.ts` | S1-07, S2-18 |
| `apps/server/src/clock/files.ts` | S1-07, S2-18 |
| `apps/server/src/clock/notices.ts` | S1-07, S2-16 |
| `apps/server/src/clock/on-call.ts` | S1-07, S4-13 |
| `apps/server/src/clock/refunds.ts` | S1-07, S7-02 |
| `apps/server/src/clock/retention.ts` | S1-07, S2-18 |
| `apps/server/src/clock/trust-report.ts` | S1-07, S2-17 |
| `apps/server/src/demo.ts` | S2-09, S3-18 |
| `apps/server/src/files.ts` | S2-31, S4-08 |
| `apps/server/src/live.ts` | S2-24, S4-04 |
| `apps/server/src/matching.ts` | S2-12, S6-03 |
| `apps/server/src/modules/bulk-import.ts` | S6-01, S6-06 |
| `apps/server/src/modules/commerce/features.ts` | S1-05, S7-05 |
| `apps/server/src/modules/commerce/land-record.ts` | S1-05, S7-04 |
| `apps/server/src/modules/commerce/payments.ts` | S1-05, S7-02 |
| `apps/server/src/modules/commerce/plans.ts` | S1-05, S7-02 |
| `apps/server/src/modules/commerce/professionals.ts` | S1-05, S2-29 |
| `apps/server/src/modules/commerce/push.ts` | S1-05, S2-23 |
| `apps/server/src/modules/commerce/trust-report.ts` | S1-05, S2-17 |
| `apps/server/src/modules/conversations/chats.ts` | S1-02, S2-26 |
| `apps/server/src/modules/conversations/messages.ts` | S1-02, S2-26 |
| `apps/server/src/modules/conversations/recording.ts` | S1-02, S2-24 |
| `apps/server/src/modules/conversations/reviews.ts` | S1-02, S2-25 |
| `apps/server/src/modules/conversations/sellers.ts` | S1-02, S2-25 |
| `apps/server/src/modules/conversations/shared.ts` | S1-02, S2-26 |
| `apps/server/src/modules/conversations/visits.ts` | S1-02, S2-25 |
| `apps/server/src/modules/identity/blocks.ts` | S1-04, S2-23 |
| `apps/server/src/modules/identity/consents.ts` | S1-04, S2-21 |
| `apps/server/src/modules/identity/contacts.ts` | S1-04, S2-20 |
| `apps/server/src/modules/identity/deletion.ts` | S1-04, S2-21 |
| `apps/server/src/modules/identity/export.ts` | S1-04, S2-21 |
| `apps/server/src/modules/identity/nominee.ts` | S1-04, S2-20 |
| `apps/server/src/modules/identity/notices.ts` | S1-04, S2-23 |
| `apps/server/src/modules/identity/profile.ts` | S1-04, S2-20 |
| `apps/server/src/modules/identity/sessions.ts` | S1-04, S2-19 |
| `apps/server/src/modules/identity/shared.ts` | S1-04, S2-19 |
| `apps/server/src/modules/identity/sign-in.ts` | S1-04, S2-19 |
| `apps/server/src/modules/insights.ts` | S2-17, S7-07 |
| `apps/server/src/modules/leads.ts` | S6-01, S6-07 |
| `apps/server/src/modules/live-socket.ts` | S2-24, S4-04 |
| `apps/server/src/modules/locality-reviews.ts` | S6-01, S6-10 |
| `apps/server/src/modules/market.ts` | S2-33, S4-02 |
| `apps/server/src/modules/offers/appointments.ts` | S1-03, S2-27 |
| `apps/server/src/modules/offers/authority.ts` | S1-03, S2-13 |
| `apps/server/src/modules/offers/lifecycle.ts` | S1-03, S2-10 |
| `apps/server/src/modules/offers/papers.ts` | S1-03, S2-13 |
| `apps/server/src/modules/organisations.ts` | S6-01, S6-05 |
| `apps/server/src/modules/partners.ts` | S7-01, S7-11 |
| `apps/server/src/modules/places.ts` | S2-08, S6-13 |
| `apps/server/src/modules/projects.ts` | S6-01, S6-03 |
| `apps/server/src/modules/rent-papers.ts` | S7-01, S7-06 |
| `apps/server/src/modules/search/comparison.ts` | S1-06, S2-22 |
| `apps/server/src/modules/search/saved.ts` | S1-06, S2-22 |
| `apps/server/src/modules/search/sitemap.ts` | S1-06, S4-06 |
| `apps/server/src/modules/shared-living.ts` | S7-01, S7-06 |
| `apps/server/src/modules/staff/access.ts` | S1-01, S2-03 |
| `apps/server/src/modules/staff/accounts.ts` | S1-01, S2-02 |
| `apps/server/src/modules/staff/audit.ts` | S1-01, S2-06 |
| `apps/server/src/modules/staff/authority.ts` | S1-01, S2-04 |
| `apps/server/src/modules/staff/corrections.ts` | S1-01, S2-07 |
| `apps/server/src/modules/staff/data-requests.ts` | S1-01, S2-21 |
| `apps/server/src/modules/staff/live-video.ts` | S1-01, S2-27 |
| `apps/server/src/modules/staff/matches.ts` | S1-01, S2-14 |
| `apps/server/src/modules/staff/papers.ts` | S1-01, S2-04 |
| `apps/server/src/modules/staff/places.ts` | S1-01, S2-08 |
| `apps/server/src/modules/staff/queues.ts` | S1-01, S2-06 |
| `apps/server/src/modules/staff/roles.ts` | S1-01, S2-01 |
| `apps/server/src/modules/staff/shared.ts` | S1-01, S2-06 |
| `apps/server/src/modules/staff/state-rules.ts` | S1-01, S2-08 |
| `apps/server/src/modules/staff/visits.ts` | S1-01, S2-07 |
| `apps/server/src/modules/staff/workspace.ts` | S1-01, S2-05 |
| `apps/server/src/modules/trust/appeals.ts` | S1-05, S2-02 |
| `apps/server/src/modules/trust/complaints.ts` | S1-05, S2-28 |
| `apps/server/src/modules/trust/shared.ts` | S1-05, S2-28 |
| `apps/server/src/publishing.ts` | S2-09, S4-03 |
| `apps/server/src/read-text.ts` | S2-30, S2-32 |
| `apps/server/src/restriction.ts` | S1-13, S2-02 |
| `apps/server/src/seed.ts` | S2-08, S7-09 |
| `apps/server/src/take-down.ts` | S2-31, S4-08 |
| `apps/server/test/clock/jobs.test.ts` | S1-14, S2-17 |
| `apps/server/test/clock/notices.test.ts` | S1-14, S2-16 |
| `apps/server/test/clock/retention.test.ts` | S1-14, S2-18 |
| `apps/server/test/conversations/calls.test.ts` | S1-14, S2-24 |
| `apps/server/test/conversations/chats.test.ts` | S1-14, S2-26 |
| `apps/server/test/conversations/visits.test.ts` | S1-14, S2-25 |
| `apps/server/test/crash.test.ts` | S0-04, S2-16 |
| `apps/server/test/identity/notices.test.ts` | S1-14, S2-23 |
| `apps/server/test/identity/sign-in.test.ts` | S1-14, S2-19 |
| `apps/server/test/live-socket.test.ts` | S2-24, S4-04 |
| `apps/server/test/market.test.ts` | S1-14, S2-33 |
| `apps/server/test/media/reading.test.ts` | S1-14, S2-30 |
| `apps/server/test/media/uploads.test.ts` | S1-14, S2-31 |
| `apps/server/test/offers/authority.test.ts` | S1-14, S2-13 |
| `apps/server/test/offers/create.test.ts` | S1-14, S2-12 |
| `apps/server/test/offers/lifecycle.test.ts` | S1-14, S2-10 |
| `apps/server/test/offers/publishing.test.ts` | S1-14, S2-09 |
| `apps/server/test/properties.test.ts` | S1-14, S2-22 |
| `apps/server/test/search/results.test.ts` | S1-14, S2-33 |
| `apps/server/test/search/saved.test.ts` | S1-14, S2-22 |
| `apps/server/test/senders.test.ts` | S0-05, S2-15 |
| `apps/server/test/staff/access.test.ts` | S1-14, S2-03 |
| `apps/server/test/staff/accounts.test.ts` | S1-14, S2-02 |
| `apps/server/test/staff/corrections.test.ts` | S1-14, S2-07 |
| `apps/server/test/staff/matches.test.ts` | S1-14, S2-14 |
| `apps/server/test/staff/queues.test.ts` | S1-14, S2-06 |
| `apps/server/test/staff/state-rules.test.ts` | S1-14, S2-08 |
| `apps/server/test/trust/complaints.test.ts` | S1-14, S2-28 |
| `apps/web/app/[lang]/account/[[...path]]/page.tsx` | S3-03, S6-01 |
| `apps/web/app/[lang]/account/sections/call.tsx` | S3-03, S7-03 |
| `apps/web/app/[lang]/account/sections/chat.tsx` | S1-08, S3-04 |
| `apps/web/app/[lang]/account/sections/chat/composer.tsx` | S1-08, S3-04 |
| `apps/web/app/[lang]/account/sections/chat/list.tsx` | S1-08, S3-04 |
| `apps/web/app/[lang]/account/sections/chat/thread.tsx` | S1-08, S3-04 |
| `apps/web/app/[lang]/account/sections/chat/visit-card.tsx` | S1-08, S3-04 |
| `apps/web/app/[lang]/account/sections/media-manager.tsx` | S3-05, S6-12 |
| `apps/web/app/[lang]/account/sections/messages.tsx` | S3-04, S6-07 |
| `apps/web/app/[lang]/account/sections/notices.tsx` | S3-06, S6-07 |
| `apps/web/app/[lang]/account/sections/offer.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/checklist.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/owner.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/proof.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/removal.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/steps.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/terms.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offer/video-check.tsx` | S1-08, S3-01 |
| `apps/web/app/[lang]/account/sections/offers.tsx` | S3-06, S6-07 |
| `apps/web/app/[lang]/account/sections/payments.tsx` | S3-06, S7-02 |
| `apps/web/app/[lang]/account/sections/saved.tsx` | S3-06, S6-09 |
| `apps/web/app/[lang]/account/sections/settings.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/contacts.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/data.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/nominee.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/passkeys.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/profile.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/account/sections/settings/sessions.tsx` | S1-08, S3-02 |
| `apps/web/app/[lang]/commercial/page.tsx` | S3-17, S6-04 |
| `apps/web/app/[lang]/page.tsx` | S3-17, S4-03 |
| `apps/web/app/[lang]/projects/projects.module.css` | S3-17, S6-03 |
| `apps/web/app/[lang]/property/[id]/costs.tsx` | S1-10, S3-10 |
| `apps/web/app/[lang]/property/[id]/parts.tsx` | S3-10, S6-13 |
| `apps/web/app/[lang]/property/[id]/seller-row.tsx` | S1-10, S3-10 |
| `apps/web/app/[lang]/seller/[id]/page.tsx` | S3-17, S4-06 |
| `apps/web/app/[lang]/staff/admin.tsx` | S3-08, S7-12 |
| `apps/web/app/[lang]/staff/console.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/approvals.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/authority.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/complaints.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/corrections.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/live-video.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/visits.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/matches.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/offers.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/queues/papers.tsx` | S1-09, S3-07 |
| `apps/web/app/[lang]/staff/workspace.tsx` | S1-09, S3-07 |
| `apps/web/components/map.tsx` | S3-13, S7-09 |
| `apps/web/components/panorama.tsx` | S3-16, S7-08 |
| `apps/web/e2e/account.spec.ts` | S1-14, S3-02 |
| `apps/web/e2e/contact.spec.ts` | S1-14, S3-04 |
| `apps/web/e2e/listing.spec.ts` | S1-14, S3-09 |
| `apps/web/e2e/offer.spec.ts` | S1-14, S3-01 |
| `apps/web/e2e/public.spec.ts` | S1-14, S3-17 |
| `apps/web/e2e/stack.ts` | S0-04, S3-18 |
| `apps/web/e2e/staff.spec.ts` | S1-14, S3-07 |
| `apps/web/lib/copy.test.ts` | S0-04, S3-17 |
| `apps/web/lib/live.ts` | S3-03, S4-04 |
| `apps/web/lib/map-supplier.ts` | S3-13, S7-09 |
| `apps/web/next.config.ts` | S3-13, S4-10 |
| `apps/web/public/sw.js` | S3-17, S6-08 |
| `deploy/Caddyfile` | S4-07, S4-10 |
| `deploy/marketplace-backup.service` | S2-34, S4-09 |
| `docs/18-speed.md` | S4-11, S7-10 |
| `docs/24-pilot.md` | S5-07, S5-08 |
| `docs/legal/listing-ranking-policy.md` | S4-12, S5-06 |

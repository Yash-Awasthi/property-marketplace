# Data model

Status: draft 2, 24 December 2026. The schema is in [001_core.sql](../database/001_core.sql), [002_full_product.sql](../database/002_full_product.sql) [003_access.sql](../database/003_access.sql) and the numbered files after them. The rule tests are in [database/tests](../database/tests/).

## 1. Groups of tables

| Group          | Tables                                                                                     | Owner module          |
| -------------- | ------------------------------------------------------------------------------------------ | --------------------- |
| Accounts       | account, account_role, sign_in_code, passkey, session, consent, data_request               | Identity              |
| Checks         | verification, document, authority, site_visit, live_video_check                            | Verification          |
| Places and law | locality, state_rule_set, land_record, place, locality_price                               | Land and state rules  |
| Properties     | property, property_identity, property_change, property_merge, match_decision               | Property and offers   |
| Offers         | offer, price_history, offer_event                                                          | Property and offers   |
| Media          | media                                                                                      | Media                 |
| Search         | saved_property, saved_search, comparison_item                                              | Search                |
| Contact        | conversation, message, account_block, visit, visit_share, call_record, recording           | Conversations         |
| Trust          | complaint, complaint_reply, complaint_appeal, review, professional, referral, trust_report | Trust and support     |
| Money          | product_setting, plan, subscription, campaign, payment, refund, payment_notice             | Billing and campaigns |
| Staff          | staff_approval, staff_access, audit_event                                                  | Staff console         |
| Duties         | security_event, legal_order, legal_hold, data_incident, data_incident_person, nominee      | Duties, identity      |
| Shared         | notification, notification_choice, request_key, rate_limit, system_run                     | Notifications, server |

Background jobs use tables created by the job library.

## 2. Main decisions

- **Property and offer are separate.** The real place exists once. Price, terms and seller belong to the offer.
- **Identity keys** are built from official codes, for example `khasra|<village code>|48/1`. A property can have several keys. Each key can belong to only one property.
- **Merging** keeps the old property and points it to the surviving one, so old links and history still work. The merge record lists what moved, so it can be undone. If one seller has offers on both, the older offer is closed first.
- **Money** is a whole number of paise. Decimal rounding errors cannot occur.
- **Identifiers** are time-ordered UUIDs. They do not reveal how many records exist, although they do reveal roughly when a record was made.
- **Phone and email** have two forms: a keyed hash for finding an account and an encrypted value for sending messages. The key is kept outside the database. The API's role cannot read either column. It asks `account_by_contact` with a known hash, or `own_contact` for the signed-in person.
- **History** of price, status, consent and audit can only be added to. Only the scheduled retention job may remove old rows. This guards against mistakes in the application, not against a database administrator, so audit logs are also copied to separate storage.
- **Private data** has row rules. The API must name the signed-in person in each transaction, or it sees no chats or ownership papers. Staff need a named reason and at most 8 hours of access to one item. The website has no database role. Other private tables, such as payments, visits and sessions, rely on checks in the API, so the interface tests must cover every role against them.
- **Boundaries** use PostgreSQL's built-in shape for fast overlap checks, and keep the seller's original drawing.
- **Details that differ by property type** are in a checked JSON field. Anything used for a rule or a common filter is a normal column.

## 3. Limits enforced outside the database

These need more than one row or an outside fact, so the server checks them inside the same transaction:

- Pin is inside the chosen district, and matches the typed address.
- Likely duplicates are scored and sent for review.
- Contact is refused when a property is frozen or a person is blocked.
- State rules, such as the deposit limit, match the rule version recorded on the offer.
- Boundary lines do not cross themselves.

## 4. Added after the first draft

| Table or column               | Purpose                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `offer_check`                 | Result of each of the 11 checks for an offer                                          |
| `offer_paper`                 | Papers of the state's checklist, with their review                                    |
| `fraud_signal`                | Unusual behaviour for a reviewer to look at. It never hides or blocks by itself       |
| `complaint.conversation_id`   | The chat a reported message belongs to                                                |
| `session.with_passkey`        | Staff work opens only in such a session                                               |
| `media.added_by`              | Photos taken by staff on a visit. The seller cannot change them                       |
| `document.content_hash`       | Finds one paper used by two accounts                                                  |
| `security_event`              | Sign-ins, wrong codes, opened papers and similar. Added to only, deleted after a year  |
| `legal_order`                 | An order, its time limit and what was done                                            |
| `legal_hold`                  | Accounts whose records may not be deleted, and for which order                        |
| `data_incident`               | An incident with its report times and the message to people                            |
| `data_incident_person`        | Who is affected, and when each was told                                               |
| `nominee`                     | Who may act for a person, with an encrypted contact                                   |
| `system_run`                  | When the last backup and the last warning ran                                         |
| `notification.attempts`, `next_try_at` | A failed notice is tried again up to five times                              |

A file sent in a chat is a document of kind `chat`. A row rule lets the other member read it only when a message from the file's owner names it.

## 5. Test results on 24 December 2026

Run on PostgreSQL 18 in temporary local containers.

| Test                                                                | Result                                                            |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Core rules                                                          | 22 of 22 passed                                                   |
| Added product rules                                                 | 16 of 16 passed                                                   |
| Sign-in, history and private access rules                           | 19 of 19 passed                                                   |
| Crash during writes, using a smaller trial version of the design    | 80,443 confirmed writes, none lost and no duplicates              |
| Map and price search, 300,000 properties, 20 people at once, laptop | 95% within 19 ms, 99% within 24 ms, about 1,350 searches a second |

The speed test used invented, evenly spread properties and had no text search, network, photos or other traffic. The crash test should be repeated on the final schema once the server code exists.

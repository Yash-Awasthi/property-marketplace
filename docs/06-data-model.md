# Data model

Status: draft 2, 24 December 2026. The schema is in [001_core.sql](../database/001_core.sql), [002_full_product.sql](../database/002_full_product.sql) [003_access.sql](../database/003_access.sql) and the numbered files after them. The rule tests are in [database/tests](../database/tests/).

## 1. Tables

<!-- list: tables. Written by scripts/check-docs.mjs, only the last column by hand -->

| Table | Kind | What it holds |
| --- | --- | --- |
| `account` | public | A person, with name, language, quiet hours, encrypted contacts and their hashes. Columns with contacts are closed to the API |
| `account_block` | private | Who blocked whom |
| `account_role` | private | Member, reviewer, support or admin |
| `account_storage` | private | How many bytes a person has stored, in all and today |
| `audit_event` | staff | What staff and the program decided, with the reason. Added to only |
| `authority` | private | The right to offer: title paper, owner's yes, power of attorney or project registration, with its check |
| `banned_contact` | staff | Keyed hash of the number or email of a banned person who deleted the account, for a year |
| `business` | private | A local business that advertises, one for an account, with what an administrator decided. Its adverts are rows of `campaign` |
| `call_record` | private | Calls between two people and those of a video check: when, how long, how they ended |
| `campaign` | private | Adverts, off until fees are switched on |
| `campaign_day` |  | Views, contacts and cost of an advert for each day |
| `campaign_view` |  | Coded marks that count a visitor of an advert once a day. Deleted after two days |
| `capture` | private | A link that opens the camera at a property, once and for 24 hours, with the number to say in the video |
| `capture_file` | private | A photo or video made with it: where and when. The file is encrypted, never public, and deleted after 90 days |
| `care_message` | private | What the person and customer care wrote about one question |
| `care_request` | private | A question to customer care, or a call that an owner asked for, with its number, state and time |
| `city_around` | public | The places outside a city that people of that city also mean, such as Birgaon for Raipur |
| `comparison_item` | private | Properties a person compares |
| `complaint` | private | Reports about anything, with their time limits, the group they belong to and the decision |
| `complaint_appeal` | private | The second look at a decision, by another reviewer |
| `complaint_file` | private | Papers that came with a report |
| `complaint_reply` | private | Answers and additions |
| `consent` | private | Each yes or no to a purpose, with the version of the notice. Added to only |
| `contact_change` | private | A new number or email that waits for its 72 hours |
| `conversation` | private | One chat for each buyer and offer, with who read what and who allows calls |
| `data_incident` | staff | An incident with its report times and the message to people |
| `data_incident_person` | staff | Who is affected, and when each was told |
| `data_request` | private | Copy, correction, deletion or nomination, with its time limit and result |
| `deal` | private | What was sold or let, what seller and buyer say about it, and whether it counts for the mark of a verified seller |
| `document` | private | Private papers and files of chats. The file itself is encrypted |
| `fee_line` | private | What one order buys for one place: days, and whether it is sponsored |
| `fee_order` | private | One payment for places, with its tax |
| `fee_place` | private | A paid place of a seller, the listing it serves now, and its last day. The days wait for the first publication and stand still while a check hides the listing |
| `fee_price` | public | What a public listing costs for 30 days by its number in the seller's count, for a city, type, intent and price band |
| `feedback` | private | What visitors think of the site: a rating from 1 to 5, a text, the page, and what we did with it. It is not a report |
| `fraud_signal` | staff | Unusual behaviour for a reviewer to look at. It never hides or blocks by itself |
| `held_message` | private | Chat messages that were not delivered, with the reason and what a reviewer decided. One that is released becomes a message with the same id |
| `invoice_series` |  | The last number of each series of invoices, so that none is left out |
| `land_record` | staff | A saved official land record with its source and date |
| `lead` |  | Where the seller's side stands with an enquiry. The buyer never sees it |
| `lead_note` |  | Notes and reminders of the seller's side about an enquiry |
| `legal_hold` | staff | Accounts whose records may not be deleted, and for which order |
| `legal_order` | staff | An order, its time limit and what was done |
| `listing_import` |  | A file with many listings and what became of it |
| `listing_import_row` |  | One line of such a file, its faults and the offer made from it |
| `live_video_check` | private | The video call for land: offered times, the one agreed on, what was seen |
| `locality` | public | States, districts, cities and localities with official code, both names, other names, centre and PIN codes, and the areas learned from what sellers type (`learned`). An area that staff joined to another points to it |
| `locality_price` | public | Asking prices for each locality, type and month |
| `locality_review` |  | What a resident says about a place, how that was checked and whether it is shown |
| `match_decision` | staff | Pairs that may be the same property, and what was decided |
| `media` | private | Photos, videos, tours and models, with their check. Files that wait or are hidden show only to their seller and staff |
| `message` | private | Messages of a chat, in order |
| `nominee` | private | Who may act for a person, with an encrypted contact |
| `notification` | private | Notices, one row for each way they go out, with up to five tries |
| `notification_choice` | private | Which notices a person wants, and how |
| `offer` | private | Price, terms and state of one seller for one property. Drafts show only to their seller |
| `offer_check` | private | The result of each of the twelve checks, with the facts it was decided on |
| `offer_day` | public | Views and contacts of an offer for each day, and how often it stood above the results |
| `offer_event` | public | Each change of state of an offer. Added to only |
| `offer_paper` | private | Papers of the state's checklist, with their review |
| `offer_view` | public | Who has seen an offer today, as a hash, so that a person counts once |
| `organisation` |  | An office of a broker, builder or company |
| `organisation_invite` |  | Open invitations to an office, with a coded contact |
| `organisation_member` |  | Who works in an office, the role and the rights |
| `organisation_sign_in` |  | The office's own account system, if its people sign in through it |
| `partner_address` |  | Where an office's own program receives events |
| `partner_event` |  | Events for that program, with the tries to deliver them |
| `partner_key` |  | Keys of an office's own programs: rights, end and a hash, never the key |
| `passkey` | private | Public keys for sign-in without a code |
| `passkey_challenge` | private | Questions to a passkey that wait for their answer, for five minutes |
| `payment` | private | Payments with their invoice number |
| `payment_difference` |  | Differences between our payments and those of the payment company, and who explained them |
| `payment_notice` | staff | Signed notices of the payment company, each used once |
| `pg_room` | private | The kinds of room of a PG by sharing: price of a bed, deposit and free beds. The offer carries the lowest price with a free bed |
| `phone_call` |  | Calls to ordinary phones through a lent number. No phone number is in it |
| `place` | public | Schools, stations and other landmarks, with their source |
| `place_import` | staff | Files of places that an administrator sent and another approved, and what they changed |
| `plan` | public | Plans with price and limits |
| `price_history` | public | Each change of a price. Added to only |
| `product_setting` | public | What an administrator switched on or off |
| `professional` | public | Lawyers and surveyors, with their licence and its end |
| `project_progress` |  | How far a project is built, with a date |
| `project_registration` |  | All registration numbers of a project and their end |
| `project_unit_type` |  | Kinds of flats in a project: size, plan, price and number left, each with its date |
| `property` | public | The real place, once: address, pin, area, boundary. The exact place leaves the server only with the seller's yes |
| `property_change` | staff | Each change of the pin, address, area or state. Added to only |
| `property_correction` | private | Changes that sellers propose for a property they share |
| `property_identity` | staff | Official numbers and addresses by which a property is found again |
| `property_merge` | staff | Which property was joined into which, with all that moved, so that it can be undone |
| `property_submission` | private | The facts as each seller gave them |
| `push_subscription` | private | Browsers that may be sent notices |
| `queue_claim` | staff | Who of the staff has a case in hand, and until when |
| `rate_limit` | staff | Counters for limits |
| `recording` | private | The recording of a call, with the yes of both sides |
| `referral` | private | Requests to a lawyer or surveyor and their answer |
| `refund` | private | Refunds of payments |
| `register_look` |  | What the public register of a state said about an agent or project on a day |
| `registered_price` | public | Middle prices of registered sales for a place, type and period, with source and number of sales |
| `report_figure` |  | Monthly figures for decisions. Never about fewer than ten people |
| `request_key` | private | Answers to changes, so that a repeated request gets the first one |
| `review` | private | Reviews after a visit, with one reply |
| `sale_report` | private | The question to an owner whether the property is sold, as the broker says |
| `saved_property` | private | Properties a person saved |
| `saved_search` | private | Searches a person saved, with how often they want news |
| `search_change` | staff | Properties whose search row is out of date |
| `search_miss` | staff | What a search in words did not understand, for 90 days, without the person and without long numbers |
| `search_row` | public | One row for each public property and intent, for fast search |
| `security_event` | staff | Sign-ins, wrong codes, opened papers and similar. Added to only, deleted after a year |
| `seller_answer` | public | How long buyers wait for a first answer of a seller |
| `session` | private | Signed-in browsers. Only a hash of the cookie is kept |
| `sign_in_code` | staff | One-time codes, as hashes, for five minutes |
| `site_visit` | private | The visit of staff to the place, with position and photos |
| `staff_access` | staff | Which private item a staff member opened, for which case, and until when |
| `staff_approval` | staff | What one staff member asked for and another must approve |
| `state_interest` | private | Who wants to hear when a state opens |
| `state_rule_proposal` | staff | Opening or closing of a state that waits for a second administrator |
| `state_rule_set` | public | The rules of a state in versions, with sources and the lawyer who reviewed them |
| `subscription` | private | Plans that people bought |
| `suggested_pick` | staff | Listings that an administrator put above the results, with the reason and the last day |
| `system_run` | public | When each task last ran, how it ended and how far it came. Nothing about people |
| `tax_invoice` |  | Invoices and credit notes. A row is never changed |
| `travel_time` |  | Travel times from the map supplier for a rounded point, kept only as long as its terms allow |
| `trust_report` | public | The published figures of each month |
| `verification` | private | Checks of a person: identity, broker, project or business registration, with their end |
| `visit` | private | Visits between buyer and seller, and what both said afterwards |
| `visit_share` | private | Links by which a trusted person can see a planned visit |

<!-- end of list -->

Background jobs use tables created by the job library.

## 2. Main decisions

- **Property and offer are separate.** The real place exists once. Price, terms and seller belong to the offer.
- **Identity keys** are built from official codes, for example `khasra|<village code>|48/1`. A property can have several keys. Each key can belong to only one property.
- **Merging** keeps the old property and points it to the surviving one, so old links and history still work. The merge record lists what moved, so it can be undone. If one seller has open offers of the same kind on both, the one furthest along stays, the other is closed, and the seller is told.
- **Money** is a whole number of paise. Decimal rounding errors cannot occur.
- **Identifiers** are time-ordered UUIDs. They do not reveal how many records exist, although they do reveal roughly when a record was made.
- **Phone and email** have two forms: a keyed hash for finding an account and an encrypted value for sending messages. The key is kept outside the database. The API's role cannot read either column. It asks `account_by_contact` with a known hash, or `own_contact` for the signed-in person.
- **History** of price, status, consent and audit can only be added to. Only the scheduled retention job may remove old rows. This guards against mistakes in the application, not against a database administrator, so audit logs are also copied to separate storage.
- **Private data** has row rules on every table that is not public. The server tells the database with each query who is asking, or that the program itself is at work. Without either, private rows stay hidden. Staff need a named reason and at most 8 hours of access to one item. The website has no database role.
- **Boundaries** use PostgreSQL's built-in shape for fast overlap checks, and keep the seller's original drawing.
- **Details that differ by property type** are in a checked JSON field. Anything used for a rule or a common filter is a normal column.

## 3. Limits enforced outside the database

These need more than one row or an outside fact, so the server checks them inside the same transaction:

- Pin is inside the chosen district, and matches the typed address.
- Likely duplicates are scored and sent for review.
- Contact is refused when a property is frozen or a person is blocked.
- State rules, such as the deposit limit, match the rule version recorded on the offer.
- Boundary lines do not cross themselves.

## 4. Columns worth knowing

| Column | Purpose |
| --- | --- |
| `complaint.conversation_id` | The chat a reported message belongs to |
| `session.with_passkey` | Staff work opens only in such a session |
| `media.added_by` | Photos taken by staff on a visit. The seller cannot change them |
| `document.content_hash` | Finds one paper used by two accounts |
| `notification.attempts`, `next_try_at` | A failed notice is tried again up to five times |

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

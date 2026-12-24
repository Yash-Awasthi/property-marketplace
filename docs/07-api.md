# Interface between website and server

Status: draft 2, 24 December 2026. Matches the code in `apps/server/src/modules`. Every request is checked there with a schema.

## 1. General rules

- Base path `/v1`. JSON in UTF-8. Times in UTC. Money in paise as whole numbers, named with `Paise`.
- Sign-in uses a secure cookie that pages cannot read. A request that changes data is refused when it comes from another site.
- Every change request carries `Idempotency-Key`, a unique value made by the browser. Repeating it returns the first result.
- Editing carries `If-Match` with the version. If someone else saved first, the reply is 409 with the newer version.
- Search uses `after`, an opaque position marker. Other lists are short and return the newest first.
- Limits apply per account, contact and network address.
- Private replies are marked never to be cached.

### Errors

```json
{
  "code": "PIN_ADDRESS_MISMATCH",
  "message": "The map pin is 3.2 km from the typed address.",
  "fields": { "location": "Move the pin or correct the address." },
  "requestId": "0197..."
}
```

`message` is in the user's language. `code` never changes. No internal details are returned. Sign-in can answer `NO_SMS` or `NO_EMAIL` when that sender is switched off, and `NOT_SENT` when the code could not be sent.

| Status | Meaning                                                  |
| ------ | -------------------------------------------------------- |
| 400    | Request is badly formed                                  |
| 401    | Sign in first                                            |
| 403    | Signed in, but not allowed                               |
| 404    | Not found, or hidden from this person                    |
| 409    | Conflict: newer version, duplicate or changed state      |
| 422    | A rule refused it, with the field or law named           |
| 429    | Too many requests, with the waiting time                 |
| 503    | Temporarily unavailable. Safe to retry with the same key |

## 2. Requests

### Accounts

| Method and path                     | Purpose                                 | Who    |
| ----------------------------------- | --------------------------------------- | ------ |
| POST `/auth/codes`                  | Send a one-time code                    | Anyone |
| POST `/auth/sessions`               | Sign in with a code                     | Anyone |
| POST `/auth/passkey-sessions/new`, `/auth/passkey-sessions` | Sign in with a passkey | Anyone |
| GET `/auth/sessions`                | List sessions                           | Self   |
| DELETE `/auth/sessions/{id}`        | End a session                           | Self   |
| GET, POST, DELETE `/auth/passkeys`  | Manage passkeys                         | Self   |
| GET, PUT `/me/notification-choices` | Choose alerts, channels and quiet hours | Self   |
| GET, PATCH `/me`                    | Profile and language                    | Self   |
| GET, POST `/me/consents`            | See or change consent                   | Self   |
| GET `/me/data`                      | Download own data                       | Self   |
| POST `/me/data-requests`            | Correct or delete data                  | Self   |
| GET `/me/notifications`, POST `/me/notifications/read` | Notices | Self   |
| GET, POST `/me/verifications`       | See or start checks                     | Self   |
| GET, PUT, DELETE `/me/nominee`      | Who may act for this person             | Self   |
| GET `/me/incidents`                 | Incidents that touched this person's data | Self |

### Properties and offers

| Method and path                                     | Purpose                                              | Who                     |
| --------------------------------------------------- | ---------------------------------------------------- | ----------------------- |
| POST `/properties/match`                            | Check identity and location for an existing property | Signed in               |
| POST `/offers`                                      | Create a draft. Joins or creates the property        | Signed in               |
| GET, PATCH `/offers/{id}`                           | View or edit own offer                               | Seller                  |
| POST `/offers/{id}/submit`                          | Send for checks                                      | Seller                  |
| POST `/offers/{id}/confirm-availability`            | Confirm it is still available                        | Seller                  |
| POST `/offers/{id}/close`                           | Mark sold, let or withdrawn                          | Seller                  |
| POST `/offers/{id}/authority`                       | Add ownership evidence or request owner consent      | Seller                  |
| POST `/offers/{id}/papers`                          | Add one paper of the state's checklist               | Seller                  |
| DELETE `/properties/{id}/broker-consents/{offerId}` | Withdraw a broker's consent                          | Verified owner          |
| POST `/properties/{id}/corrections`                 | Ask to correct the pin, address, area or boundary    | Seller on that property |
| GET `/properties/{id}`                              | Public property page data                            | Anyone                  |
| GET `/properties/{id}/sellers`                      | Approved sellers in published order                  | Anyone                  |
| GET `/properties/{id}/history`                      | Public price and status history                      | Anyone                  |

### Media

| Method and path             | Purpose                                         | Who                                    |
| --------------------------- | ----------------------------------------------- | -------------------------------------- |
| POST `/offers/{id}/media`   | Start a resumable upload     | Seller                                 |
| GET, PATCH `/uploads/{media or document}/{id}` | Ask for the saved position, or send the next part | Uploader |
| POST `/uploads/{media or document}/{id}/complete` | Finish and send for checks | Uploader |
| POST `/documents`           | Start the upload of a private paper             | Self                                   |
| PATCH, DELETE `/media/{id}` | Order, label or remove                          | Seller                                 |
| GET `/documents/{id}/link`  | A link that lasts 5 minutes. The view is logged | Owner of the file or assigned reviewer |

### Search

| Method and path                         | Purpose                                     | Who       |
| --------------------------------------- | ------------------------------------------- | --------- |
| GET `/search`                           | Results by text, filters, map area or shape | Anyone    |
| GET `/search/map`                       | Grouped map points                          | Anyone    |
| GET `/localities`                       | Place suggestions in Hindi and English      | Anyone    |
| PUT, DELETE `/me/saved/{propertyId}`    | Save or remove a property                   | Signed in |
| GET, POST, PATCH, DELETE `/me/searches` | Saved searches and alerts                   | Self      |

### Home, projects and prices

| Method and path  | Purpose                        | Who    |
| ---------------- | ------------------------------ | ------ |
| GET `/home`      | Home page lists and counts     | Anyone |
| GET `/projects`  | New projects, newest first     | Anyone |
| GET `/estimate`  | Asking price range for an area | Anyone |
| GET `/prices`    | Asking price per square foot by locality | Anyone |

- `/home` replies with `recent` (8, projects excluded), `rentals` (4 houses and flats), `projects` (4), `commercial` (up to 4, each with `rent` true or false), `localities` (up to 12, each with `id`, `nameEn`, `nameHi`, `count` and `low`, the lowest sale price in paise) and `types` (`type` and `count` for every property type).
- `/projects` takes optional `locality` (id), `ready` (`now` or `later`) and `after` (0 to 1000, the number to skip). It replies with `items`, at most 20, and `more`. Each item is a card with `reraNumber`, `readyBy`, `totalUnits` and `builder` (`id` and `name`, or null).
- `/estimate` needs `locality`, `type`, `intent` (`sale` or `rent`) and `area` in square feet. It replies with `records`, `low`, `middle` and `high` in paise, the quartiles of live asking rates times the area. A property with several sellers counts once, and a project is not accepted as a type. Below 10 records the three figures are null.
- `/prices` needs `intent` and `type`, which cannot be a project. It replies with `minimum` (10) and `items`, at most 100, each with `id`, `nameEn`, `nameHi`, `records`, `low`, `middle` and `high` in paise per square foot. Below the minimum the figures are null.

Merged properties are left out of all four. Frozen ones are left out too, except in the counts by type, which match the search they link to. Every property card, here and in search, has `photos` (the first five from all live sellers) and `photoCount`. A file that two sellers sent counts once.

### Conversations

| Method and path                           | Purpose                                       | Who                     |
| ----------------------------------------- | --------------------------------------------- | ----------------------- |
| POST `/offers/{id}/conversations`         | Contact one chosen seller                     | Signed in               |
| GET `/conversations`                      | Own conversations                             | Self                    |
| GET, POST `/conversations/{id}/messages`  | Read or send. Reading accepts `afterSequence` and `beforeSequence`. A message may name an uploaded file | Members                 |
| PUT `/conversations/{id}/call-permission` | Allow or stop calls                           | Members                 |
| POST `/conversations/{id}/calls`          | Ring the other person                         | Members with permission |
| POST `/calls/{id}/{action}`               | Answer, decline or end                        | Members                 |
| GET `/me/relay`                           | Relay addresses with a password for a few hours | Signed in             |
| POST `/conversations/{id}/visits`         | Propose a visit                               | Members                 |
| POST `/visits/{id}/{action}`              | Accept, change, cancel or complete            | Members                 |
| POST `/visits/{id}/share`                 | Create a private safety link                  | Members                 |
| PUT, DELETE `/me/blocks/{accountId}`      | Block or unblock                              | Self                    |

### Advanced features

| Method and path                                                   | Purpose                                        | Who                     |
| ----------------------------------------------------------------- | ---------------------------------------------- | ----------------------- |
| POST `/offers/{id}/live-video`                                    | Book a live video check                        | Seller                  |
| POST `/offers/{id}/site-visits`                                   | Request a staff visit                          | Seller                  |
| GET `/properties/{id}/land-record`                                | Saved land record with source and date         | Signed in               |
| GET `/professionals`, POST `/referrals`                           | Find and request a lawyer or surveyor          | Anyone, signed in       |
| GET `/properties/{id}/distances`                                  | Distance to chosen places                      | Anyone                  |
| PUT `/me/comparison`                                              | Set up to four properties to compare           | Signed in               |
| GET `/localities/{id}/prices`                                     | Asking price trend with record count           | Anyone                  |
| PUT `/calls/{id}/recording-consent`                               | Agree to or stop recording                     | Members                 |
| POST `/visits/{id}/review`                                        | Review after a confirmed visit                 | Visit members           |
| GET `/me/reviews`, POST `/reviews/{id}/reply`                     | Reviews about oneself, and one reply           | Reviewed person         |
| GET `/plans`, POST `/subscriptions`, DELETE `/subscriptions/{id}` | See, buy or cancel a plan                      | Signed in               |
| GET `/me/invoices`, POST `/staff/payments/{id}/refund`                  | Invoices and refunds                           | Self, administrator     |
| POST `/payments/notices`                                          | Signed notice from the payment company         | Payment company         |
| GET, POST, PATCH `/campaigns`                                     | Manage advertising                             | Broker or builder       |
| GET `/trust-report`                                       | Published trust figures                        | Anyone                  |

### Trust and staff

| Method and path                            | Purpose                                                    | Who                            |
| ------------------------------------------ | ---------------------------------------------------------- | ------------------------------ |
| POST `/complaints`                         | Report something                                           | Anyone                         |
| GET `/complaints/{number}`                 | Follow progress                                            | Reporter                       |
| POST `/complaints/{number}/appeal`         | Ask for a second decision                                  | Affected person                |
| GET `/staff/queues/{name}`                 | Work queue by deadline                                     | Staff by role                  |
| POST `/staff/matches/{id}/decision`        | Same or different property                                 | Reviewer                       |
| POST `/staff/offers/{id}/decision`         | Approve, refuse or remove with a reason                    | Reviewer                       |
| POST `/staff/papers/{id}/decision`         | Review a checklist paper                                   | Reviewer                       |
| POST `/staff/signals/{id}/decision`        | Close a report of unusual behaviour                        | Reviewer                       |
| POST `/staff/site-visits/{id}/photos`      | Add a photo taken on a staff visit                         | Reviewer                       |
| POST `/staff/properties/{id}/land-record`  | Save a land record with its source                         | Reviewer                       |
| POST `/staff/approvals/{id}`               | Second approval                                            | Second reviewer                |
| POST `/staff/merges/{id}/undo`             | Undo a property merge                                      | Reviewer, with second approval |
| POST `/staff/complaints/{number}/decision` | Decide a complaint. Appeals use `appeal-decision`          | Reviewer, another for appeals  |
| POST `/staff/complaints/{number}/reply`    | Answer the reporter                                        | Reviewer or support            |
| POST `/staff/accounts/find`                | Find one person by exact contact, with a recorded reason   | Reviewer or support            |
| POST `/staff/accounts/{id}/action`         | Restrict, restore or ask for a ban                         | Reviewer                       |
| POST `/staff/roles`                        | Ask to give a staff role                                   | Administrator                  |
| PUT `/staff/features/{name}`               | Switch fees or advertising on or off                       | Administrator                  |
| POST `/staff/access`                       | Open one private item for a named case, for a limited time | Reviewer                       |
| GET, POST `/staff/state-rules`             | View or add rule versions                                  | Administrator                  |
| GET `/staff/audit`                         | Search the audit log                                       | Administrator                  |
| GET, POST `/staff/orders`                  | List or record a legal order. `all=true` adds finished ones | Reviewer                      |
| POST `/staff/orders/{id}/decision`         | Remove, give information, keep safe or refuse              | Reviewer                       |
| POST `/staff/orders/{id}/holds`            | Keep one more account's records                            | Reviewer                       |
| DELETE `/staff/orders/{id}/holds/{accountId}` | End a hold                                              | Reviewer who did not record the order |
| GET, POST `/staff/incidents`, PATCH `/staff/incidents/{id}` | List, open or complete an incident        | Administrator                  |
| POST `/staff/incidents/{id}/people`        | Add affected accounts, by id or by sign-in period          | Administrator                  |
| POST `/staff/incidents/{id}/tell`, `/close` | Tell everyone once, then close with the lessons           | Administrator                  |
| POST `/staff/security-events`              | One account's security events, with a recorded reason      | Administrator                  |
| POST `/staff/accounts/{id}/nominee`        | Read a nominee, with a recorded reason                     | Support                        |

### Search engines

`GET /sitemap` lists public properties for the website's own `sitemap.xml`. Demonstration properties stay out.

### Health

`/health/live` says the program runs. `/health/ready` says it can reach the database and storage. Neither reveals details. `/metrics` gives counts for monitoring and answers only to `METRICS_TOKEN`.

## 3. Live events

One WebSocket at `/v1/live`, opened with the signed-in cookie. The server checks the origin, membership and blocks for every event.

| Event                        | Direction   | Content                                                      |
| ---------------------------- | ----------- | ------------------------------------------------------------ |
| `message.send`               | To server   | Browser-made id, conversation, text                          |
| `message.saved`              | To sender   | Id, order number, time. Only now does the screen show "sent" |
| `message.new`                | To receiver | Message                                                      |
| `conversation.read`          | Both        | Last order number read                                       |
| `call.changed`               | To members  | Ringing, answered, ended, permission or recording            |
| `call.signal`                | Both        | Lets the two browsers of one call find each other            |
| `visit.changed`              | To members  | Visit and new status                                         |
| `offer.changed`              | To viewers  | New price or status                                          |
| `session.ended`              | To browser  | Sign in again                                                |

After reconnecting, the browser asks for messages after its last order number. If the socket cannot open, it sends messages by normal request and checks for new ones every 10 seconds.

## 4. Submitting an offer

1. The browser sends identity, pin, address, price and area to `/properties/match`.
2. The reply is `new`, `same` with the existing property, or `possible` with choices.
3. The browser creates the offer. The server repeats the match inside the transaction, because someone else may have submitted meanwhile.
4. The seller adds media and evidence, then submits.
5. Checks run in the background. The page shows each one as waiting, passed or needing action.
6. When all pass, the database allows the offer to go live.

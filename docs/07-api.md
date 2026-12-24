# Interface between website and server

Status: draft 1, 24 December 2026. The machine-readable version (OpenAPI) will be generated from the code, so it cannot drift from what runs.

## 1. General rules

- Base path `/v1`. JSON in UTF-8. Times in UTC. Money in paise as whole numbers, named with `Paise`.
- Sign-in uses a secure cookie. Requests that change data also need a same-site check and a token.
- Every change request carries `Idempotency-Key`, a unique value made by the browser. Repeating it returns the first result.
- Editing carries `If-Match` with the version. If someone else saved first, the reply is 409 with the newer version.
- Lists use `limit`, at most 50, and `after`, an opaque position marker.
- Unknown fields are refused. Limits apply per account, device and network.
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

`message` is in the user's language. `code` never changes. No internal details are returned.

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
| POST `/auth/sessions`               | Sign in with a code or passkey          | Anyone |
| GET `/auth/sessions`                | List sessions                           | Self   |
| DELETE `/auth/sessions/{id}`        | End a session                           | Self   |
| GET, POST, DELETE `/auth/passkeys`  | Manage passkeys                         | Self   |
| GET, PUT `/me/notification-choices` | Choose alerts, channels and quiet hours | Self   |
| GET, PATCH `/me`                    | Profile and language                    | Self   |
| GET, POST `/me/consents`            | See or change consent                   | Self   |
| POST `/me/data-requests`            | Download, correct or delete data        | Self   |
| GET, POST `/me/verifications`       | See or start checks                     | Self   |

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
| DELETE `/properties/{id}/broker-consents/{offerId}` | Withdraw a broker's consent                          | Verified owner          |
| POST `/properties/{id}/corrections`                 | Ask to correct the pin, address, area or boundary    | Seller on that property |
| GET `/properties/{id}`                              | Public property page data                            | Anyone                  |
| GET `/properties/{id}/sellers`                      | Approved sellers in published order                  | Anyone                  |
| GET `/properties/{id}/history`                      | Public price and status history                      | Anyone                  |

### Media

| Method and path             | Purpose                                         | Who                                    |
| --------------------------- | ----------------------------------------------- | -------------------------------------- |
| POST `/offers/{id}/media`   | Start a resumable upload and get part links     | Seller                                 |
| POST `/media/{id}/complete` | Finish and send for checks                      | Seller                                 |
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

### Conversations

| Method and path                           | Purpose                                       | Who                     |
| ----------------------------------------- | --------------------------------------------- | ----------------------- |
| POST `/offers/{id}/conversations`         | Contact one chosen seller                     | Signed in               |
| GET `/conversations`                      | Own conversations                             | Self                    |
| GET, POST `/conversations/{id}/messages`  | Read or send. Reading accepts `afterSequence` | Members                 |
| PUT `/conversations/{id}/call-permission` | Allow or stop calls                           | Members                 |
| POST `/conversations/{id}/calls`          | Get a pass for one call                       | Members with permission |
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
| GET, POST `/referrals`                                            | Find and request a lawyer or surveyor          | Signed in               |
| GET `/properties/{id}/distances`                                  | Distance to chosen places                      | Anyone                  |
| PUT `/me/comparison`                                              | Set up to four properties to compare           | Signed in               |
| GET `/localities/{id}/prices`                                     | Asking price trend with record count           | Anyone                  |
| POST `/conversations/{id}/masked-calls`                           | Call an ordinary phone without showing numbers | Members with permission |
| PUT `/calls/{id}/recording-consent`                               | Agree to or stop recording                     | Members                 |
| POST `/visits/{id}/review`                                        | Review after a confirmed visit                 | Visit members           |
| GET `/plans`, POST `/subscriptions`, DELETE `/subscriptions/{id}` | See, buy or cancel a plan                      | Signed in               |
| GET `/me/invoices`, POST `/payments/{id}/refund`                  | Invoices and refunds                           | Self                    |
| POST `/payments/notices`                                          | Signed notice from the payment company         | Payment company         |
| GET, POST, PATCH `/campaigns`                                     | Manage advertising                             | Broker or builder       |
| GET `/trust-report/{month}`                                       | Published trust figures                        | Anyone                  |

### Trust and staff

| Method and path                            | Purpose                                                    | Who                            |
| ------------------------------------------ | ---------------------------------------------------------- | ------------------------------ |
| POST `/complaints`                         | Report something                                           | Anyone                         |
| GET `/complaints/{number}`                 | Follow progress                                            | Reporter                       |
| POST `/complaints/{number}/appeal`         | Ask for a second decision                                  | Affected person                |
| GET `/staff/queues/{name}`                 | Work queue by deadline                                     | Staff by role                  |
| POST `/staff/matches/{id}/decision`        | Same or different property                                 | Reviewer                       |
| POST `/staff/offers/{id}/decision`         | Approve, refuse or remove with a reason                    | Reviewer                       |
| POST `/staff/approvals/{id}`               | Second approval                                            | Second reviewer                |
| POST `/staff/merges/{id}/undo`             | Undo a property merge                                      | Reviewer, with second approval |
| POST `/staff/complaints/{number}/decision` | Decide a complaint or appeal                               | Assigned reviewer              |
| POST `/staff/access`                       | Open one private item for a named case, for a limited time | Reviewer                       |
| GET, POST `/staff/state-rules`             | View or add rule versions                                  | Administrator                  |
| GET `/staff/audit`                         | Search the audit log                                       | Administrator                  |

### Health

`/health/live` says the program runs. `/health/ready` says it can reach the database and storage. Neither reveals details.

## 3. Live events

One WebSocket at `/v1/live`, opened with the signed-in cookie. The server checks the origin, membership and blocks for every event.

| Event                        | Direction   | Content                                                      |
| ---------------------------- | ----------- | ------------------------------------------------------------ |
| `message.send`               | To server   | Browser-made id, conversation, text                          |
| `message.saved`              | To sender   | Id, order number, time. Only now does the screen show "sent" |
| `message.new`                | To receiver | Message                                                      |
| `conversation.read`          | Both        | Last order number read                                       |
| `call.ringing`, `call.ended` | To members  | Call reference and result                                    |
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

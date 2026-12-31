# Interface between website and server

The list of requests is compared with the code in `apps/server/src/modules` by `node scripts/check-docs.mjs`. Every request is checked there with a schema.

## General rules

- Base path `/v1`. JSON in UTF-8. Times in UTC. Money in paise as whole numbers, named with `Paise`.
- Sign-in uses a secure cookie that pages cannot read. A request that changes data is refused when it comes from another site. Another site can load pictures, and nothing else.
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

`message` is in the user's language. `code` never changes. No internal details are returned. A restricted account gets `RESTRICTED` for what it may not do now, and a suspended one gets `APPEAL_ONLY` for everything but its appeal and its own data. Sign-in can answer `NO_SMS` or `NO_EMAIL` when that sender is switched off, and `NOT_SENT` when the code could not be sent.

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

## Requests

"Who" names the least that is needed. Restricted and leaving accounts may also read whatever a signed-in person may read. An administrator may do everything that a reviewer or support may. What each role can do on the site is in [08](../product/overview.md).

<!-- list: requests. Written by scripts/check-docs.mjs, only the last column by hand -->

### Bulk import

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/imports/{id}/archive` | Signed in | Announces the ZIP archive of pictures and its size |
| POST `/imports/{id}/rows/{line}/match` | Signed in | Answers a possible match of one row: the same place or another |
| POST `/imports/{id}/start` | Signed in | Starts the rows without problems, with the yes to the public exact place |
| POST `/imports/{id}/undo` | Signed in, also restricted | Takes the whole file back: drafts deleted, other listings closed |
| GET `/imports/{id}` | Signed in | One file with the state and problems of every row |
| GET `/imports/template` | Signed in | The CSV template with English or Hindi headings |
| GET `/imports` | Signed in | Own files and how many listings may still be brought in today |
| POST `/imports` | Signed in | Test run of a CSV file: stores it with every problem and lists nothing |
| POST `/uploads/import/{id}/complete` | Signed in | Checks the archive and matches its pictures with the rows |
| GET `/uploads/import/{id}` | Signed in | How much of the archive has arrived |
| PATCH `/uploads/import/{id}` | Signed in | Sends the next part of the archive |

### Care

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/me/care/{number}/close` | Signed in, also restricted | Settled, or the call is no longer wanted |
| POST `/me/care/{number}/messages` | Signed in, also restricted | Write more. An answered question is open again |
| GET `/me/care/{number}` | Signed in | One own question with all that was written |
| GET `/me/care` | Signed in | Own questions, whether a call may be asked for, and the hours for it |
| POST `/me/care` | Signed in, also restricted | Ask in writing. An owner may ask for a call at a time instead, one open request at a time |

### Commerce

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/adverts/{id}/click` | Anyone | A person opened a local advert. Counts once a day and answers with the approved address, or with the business when its page opens |
| POST `/adverts/{id}/seen` | Anyone | The page saw the advert for a second. Counts one person once a day |
| GET `/businesses/{id}` | Anyone | The page of an approved business |
| GET `/businesses` | Anyone | Approved businesses with a running advert, by name, also of one category |
| PATCH `/campaigns/{id}` | Signed in | Pause, resume or end an own advert |
| GET `/campaigns` | Signed in | Own adverts with their figures |
| GET `/features` | Anyone | Which optional parts are on, and the public key for browser notices |
| GET `/listing-prices` | Anyone | Prices of listings, the first day of the fee or null, and the terms |
| GET `/local-adverts` | Anyone | Which places for adverts are open, and at most five adverts whose area covers a locality or a property, each with the token that counts it |
| PUT `/me/business/adverts/{id}/picture` | Signed in | The picture of an own advert, until it is paid |
| POST `/me/business/adverts/{id}/send` | Signed in | Sends an own advert to a reviewer without a payment, only while no payment company is connected |
| PUT `/me/business/adverts/{id}/video` | Signed in | One short video for an advert that is not paid yet. It is made smaller afterwards, and its state stands in the list of adverts |
| POST `/me/business/adverts` | Signed in | A new advert with its areas, what a click opens, what is paid for, budget and dates. Answers with the payment to make |
| POST `/me/business/estimate` | Signed in | How often listings in the chosen areas were opened in the last seven days |
| GET `/me/business` | Signed in | The own business, its state, the prices and the limits for areas |
| PUT `/me/business` | Signed in | Registers or changes the own business. An administrator looks again, and its adverts wait until then |
| GET `/me/invoices/{id}/document` | Signed in | Tax invoice of a payment with its credit notes, as a page to print |
| GET `/me/invoices` | Signed in | Own payments, invoices and refunds |
| PUT `/me/places/{id}/listing` | Signed in | Gives a place to another own listing |
| DELETE `/me/places/{id}` | Signed in, also restricted | Ends a place for a full refund, before the first publication or within 48 hours of a payment |
| POST `/me/places/orders` | Signed in | Orders what was quoted, with the total that was seen. Another total is refused with `PRICE_CHANGED` |
| POST `/me/places/quote` | Signed in | The whole price with tax for chosen listings and places. Changes nothing |
| GET `/me/places` | Signed in | Own paid places with their last days, own listings that need one, and how often each stood above the results |
| DELETE `/me/push-subscriptions` | Signed in, also banned | No more notices in this browser. Signing out sends it first |
| POST `/me/push-subscriptions` | Signed in, also restricted | Allow notices in this browser. They end with the session |
| GET `/me/referrals` | Signed in | Own requests to lawyers and surveyors, with their answers |
| POST `/page-faults` | Anyone | The website says that a browser had a fault. It is only counted |
| POST `/payments/{id}/page` | Signed in | Address of the payment page. Takes the name, state and tax number for the invoice |
| POST `/payments/{id}/refresh` | Signed in, also restricted | Asks the payment company again and gives the state |
| POST `/payments/notices` | The payment company | Signed notice of the payment company, each used once |
| GET `/professionals` | Anyone | Lawyers and surveyors of a state, those who pay us marked |
| POST `/referrals/answer` | Anyone | A lawyer or surveyor accepts or declines, by the link in the message |
| POST `/referrals/link` | Anyone | What the request behind that link is about |
| POST `/referrals` | Signed in | Ask a lawyer or surveyor, with consent to send the named details |
| POST `/staff/businesses/{id}/decision` | Admin | Approve or refuse a business, with a reason. `seen` is the `since` of its queue row, and an old one is refused with `CHANGED` |
| POST `/staff/campaigns/{id}/decision` | Reviewer | Allow or refuse an advert |
| PUT `/staff/features/{name}` | Admin | Switch adverts, or one of their places, on or off |
| POST `/staff/fee-calls/{id}/called` | Support | Notes that a seller was called about the end of the paid days |
| POST `/staff/land-records/{id}` | Reviewer | Close the case of a record that differs from the listing |
| PUT `/staff/listing-fee` | Admin | Sets the first day of the fee, at least 30 days ahead, or null to stop it |
| POST `/staff/listing-prices/{id}/end` | Admin | Ends a price. Where none is left, listing is free |
| GET `/staff/listing-prices` | Admin | Prices and the first day |
| POST `/staff/listing-prices` | Admin | A new price. It replaces the present one for the same case |
| GET `/staff/money` | Admin | Refunds that are stuck or late, and differences of the daily comparison |
| POST `/staff/payment-differences/{id}/explain` | Admin | Closes a difference with a reason |
| POST `/staff/payments/{id}/refund` | Admin | Refund a payment |
| PATCH `/staff/professionals/{id}` | Admin | Change a lawyer or surveyor, or take one off the list |
| GET `/staff/professionals` | Admin | All lawyers and surveyors, with licence and contact |
| POST `/staff/professionals` | Admin | Add one after checking the licence |
| POST `/staff/properties/{id}/land-record/ask` | Reviewer | Ask the land record supplier by khasra or ULPIN |
| POST `/staff/properties/{id}/land-record` | Reviewer | Save an official land record with its source |
| POST `/staff/refunds/{id}/again` | Admin | Sends a refused refund again |
| DELETE `/staff/suggested/{id}` | Admin | Takes it down again |
| PATCH `/staff/suggested/{id}` | Admin | Changes its label or its days, with a reason |
| PUT `/staff/suggested/order` | Admin | The order in which the suggested ones stand |
| POST `/staff/suggested` | Admin | Puts a property above the results as suggested or sponsored for 1 to 365 days, with a reason |
| GET `/staff/top` | Admin | Everything that stands above the results: picks of the staff and paid places, how often each was shown, and why one is not shown now |
| GET `/trust-report` | Anyone | Published trust figures |

### Conversations

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/calls/{id}/{action}` | Signed in, also restricted | Answer, decline or end a call, or say that it failed |
| PUT `/calls/{id}/recording-consent` | Signed in, also restricted | Agree to a recording or take the yes back |
| GET `/calls/{id}` | Signed in | How a call stands, for a page that waits for the phones to ring |
| PUT `/conversations/{id}/call-permission` | Signed in, also restricted | Allow or stop calls in this chat |
| POST `/conversations/{id}/calls` | Signed in | Ring the other person |
| GET `/conversations/{id}/held` | Signed in | Own messages of this chat that were not delivered, and why. The other side never sees that there are any |
| GET `/conversations/{id}/messages` | Signed in | Messages, after or before an order number |
| POST `/conversations/{id}/messages` | Signed in, also restricted | Send a message, also with an uploaded file. The same id is saved once |
| POST `/conversations/{id}/phone-calls` | Signed in | Rings the ordinary phones of both. No number is shown |
| PUT `/conversations/{id}/read` | Signed in, also restricted | Read up to this message |
| POST `/conversations/{id}/visits` | Signed in | Propose a visit |
| GET `/conversations/{id}` | Signed in | One chat with its offer and visits |
| GET `/conversations` | Signed in | Own chats, by state and words |
| POST `/me/held-messages/{id}/review` | Signed in, also restricted | The decision was wrong: ask a reviewer to look |
| GET `/me/relay` | Signed in | Relay addresses with a password for 10 minutes, for someone with an open call. A longer call asks again before it ends |
| GET `/me/reviews` | Signed in | Reviews about oneself, and visits that can be reviewed |
| GET `/me/visits` | Signed in | Own visits |
| POST `/offers/{id}/conversations` | Signed in | Contact one chosen seller. A message that is kept back is saved for its sender, and `message.held` says why |
| POST `/phone-calls/notices` | Anyone | The phone supplier has news of a call. We then ask for it |
| POST `/reviews/{id}/reply` | Signed in | One reply to a review about oneself |
| GET `/sellers/{id}` | Anyone | Public page of a seller: checks, offers and reviews |
| GET `/shared-visits/{token}` | Anyone | A planned visit, by its safety link |
| POST `/staff/visits/{id}/decision` | Reviewer | Say whether a disputed visit took place |
| GET `/staff/visits` | Reviewer | Visits where buyer and seller say different things |
| POST `/visits/{id}/{action}` | Signed in, also restricted | Accept, change or cancel a visit, or say whether it took place |
| POST `/visits/{id}/review` | Signed in | Review a seller after a visit |
| POST `/visits/{id}/share` | Signed in, also restricted | Make a safety link for a trusted person |

### Duties

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/me/incidents` | Signed in | Incidents that touched one's own data |
| POST `/staff/accounts/{id}/nominee` | Support | Read a nominee, with a recorded reason |
| POST `/staff/incidents/{id}/close` | Admin | Close an incident with its lessons |
| POST `/staff/incidents/{id}/people` | Admin | Add affected people, by id or by the time they were signed in |
| POST `/staff/incidents/{id}/tell` | Admin | Tell everyone on the list, once |
| PATCH `/staff/incidents/{id}` | Admin | Complete an incident |
| GET `/staff/incidents` | Admin | Incidents with their report times |
| POST `/staff/incidents` | Admin | Open an incident |
| POST `/staff/orders/{id}/decision` | Reviewer | Remove, give information, keep safe or refuse |
| DELETE `/staff/orders/{id}/holds/{accountId}` | Reviewer | End a hold. Not by the one who recorded the order, nor by a person the order concerns |
| POST `/staff/orders/{id}/holds` | Reviewer | Keep one more person's records. Not for an order about oneself |
| POST `/staff/orders/{id}/lift` | Reviewer | Ask to lift a removal, with the number of the new order. An administrator approves. Until then nobody reopens, submits or lists what it removed |
| GET `/staff/orders` | Reviewer | Legal orders, without those about oneself. With all=true also finished ones |
| POST `/staff/orders` | Reviewer | Record a legal order |
| POST `/staff/security-events` | Admin | Security events of one person, with a recorded reason. 200 at a time, newest first. `before` takes `next` of the page before |

### Feedback

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/feedback` | Anyone | Rate the site and say what is missing. Five a day for each person or connection |

### Identity

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/auth/codes` | Anyone | Send a one-time code by WhatsApp, SMS or email, and say which. `by: "sms"` asks for an SMS. After several tries the browser first solves a small task |
| POST `/auth/fresh/codes` | Signed in, also banned | Send a code to confirm it is still the same person |
| POST `/auth/fresh` | Signed in, also banned | Confirm with that code. Needed for sensitive changes |
| DELETE `/auth/sessions/{id}` | Signed in, also banned | End a session |
| DELETE `/auth/sessions` | Signed in, also banned | End every session except this one |
| GET `/auth/sessions` | Signed in | Where one is signed in |
| POST `/auth/sessions` | Anyone | Sign in or join with a code |
| POST `/contact-changes/stop` | Anyone | Stop a change of contact, by the link sent to the old one |
| GET `/dev/last-text` | Anyone | The last message to a number. Exists only in development |
| DELETE `/me/blocks/{id}` | Signed in, also restricted | Unblock a person |
| PUT `/me/blocks/{id}` | Signed in, also restricted | Block a person. Open calls with them end |
| GET `/me/blocks` | Signed in | The people the person has blocked |
| GET `/me/consents` | Signed in | Each purpose with yes, no or not asked |
| POST `/me/consents` | Signed in, also leaving | Say yes or no to a purpose |
| POST `/me/contacts/changes/{id}/close-empty` | Signed in, also restricted, with a fresh code | When the contact belongs to another account and one of the two is empty, close that one |
| DELETE `/me/contacts/changes/{id}` | Signed in, also leaving | Take back a change of contact that waits |
| POST `/me/contacts/changes/{id}` | Signed in, also restricted | Confirm the new contact with its code. It counts after 72 hours |
| POST `/me/contacts` | Signed in, also restricted, with a fresh code | Ask for a new number or email |
| GET `/me/data-requests/{id}/file` | Signed in, also banned | The copy of one's data, by its short link |
| GET `/me/data-requests/{id}/link` | Signed in, also banned | A link to that copy, for a few minutes |
| GET `/me/data-requests` | Signed in, also banned | Own requests with their state |
| POST `/me/data-requests` | Signed in, also banned, with a fresh code | Ask for a copy, a correction or the end of the account. An administrator cannot end theirs while fewer than two others would stay |
| GET `/me/data` | Signed in, also banned | The earlier way to the copy of one's data |
| DELETE `/me/nominee` | Signed in, also restricted, with a fresh code | Take the nominee back |
| GET `/me/nominee` | Signed in | Who may act for this person |
| PUT `/me/nominee` | Signed in, also restricted, with a fresh code | Name who may act for this person |
| GET `/me/notification-choices` | Signed in | Which notices come how |
| PUT `/me/notification-choices` | Signed in, also restricted | Change one of those choices |
| POST `/me/notifications/{id}/read` | Signed in, also leaving | One notice is read |
| POST `/me/notifications/read` | Signed in, also leaving | All notices are read |
| GET `/me/notifications` | Signed in, also banned | Notices, newest first |
| GET `/me` | Signed in, also banned | Profile, checks, contacts and what is restricted |
| PATCH `/me` | Signed in, also restricted | Change name, languages, quiet hours and the own district |
| GET `/whatsapp/notices` | Anyone | Asked once by Meta when the address is entered there. Answers only to the agreed word |
| POST `/whatsapp/notices` | Anyone | The fate of WhatsApp messages, signed by Meta. A code that could not be delivered goes again by SMS |

### Identity check

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/identity-supplier/callback` | Anyone | News from the identity supplier about one check. The answer itself is then asked for |
| POST `/me/identity-check/refresh` | Signed in | Ask the identity supplier for the answer to the own check |
| GET `/me/identity-check` | Signed in | Whether the identity supplier can be used, how far the own check is, and the consent text |
| POST `/me/identity-check` | Signed in | Consent and start a check at the identity supplier |

### Insights

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/prices` | Anyone | Asking price for each square foot by locality, and registered prices by place, 100 at a time with `page`. `district` keeps to one district |

### Leads

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/leads/{id}/notes` | Signed in | Notes and reminders on one chat, for the seller's side only |
| POST `/leads/{id}/notes` | Signed in, also restricted | Writes a note, with a reminder if wanted |
| DELETE `/leads/{id}/state` | Signed in, also restricted | Lets the state follow the chat again |
| PUT `/leads/{id}/state` | Signed in, also restricted | Sets the state by hand, after which events no longer move it |
| GET `/leads/export` | Signed in | The enquiries as a CSV file, without phone numbers, emails or words of a chat |
| POST `/leads/notes/{id}/done` | Signed in, also restricted | Marks a reminder as done |
| DELETE `/leads/notes/{id}` | Signed in, also restricted | Removes a note |
| GET `/leads` | Signed in | Enquiries, oldest first, by state, by who waits and by the responsible colleague |
| GET `/me/results/{id}` | Signed in | Views, saves, contacts and visits of one offer by week for 12 weeks |
| GET `/me/results` | Signed in | The same for all offers together |

### Live socket

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/live` | Anyone | The live connection, see Live events below |

### Locality reviews

| Request | Who | Purpose |
| --- | --- | --- |
| DELETE `/localities/{id}/reviews/mine` | Signed in, also restricted | Deletes your review of a place, unless staff hid it |
| GET `/localities/{id}/reviews/mine` | Signed in | Your review of a place with its state and, if hidden, the reason |
| PUT `/localities/{id}/reviews/mine` | Signed in | Writes or changes your review of a place; some wait for a reviewer |
| GET `/localities/{id}/reviews` | Anyone | What residents say about a place; averages only from enough ratings |

### Market

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/estimate` | Anyone | Range of asking prices for an area |
| GET `/home` | Anyone | Lists and counts of the home page |
| GET `/projects` | Anyone | Projects, newest first |

### Media

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/documents/{id}/file` | Anyone with the link | A paper, by its short link. The view is recorded |
| GET `/documents/{id}/link` | Signed in | A link that lasts five minutes, for the owner or a reviewer with a case |
| GET `/documents/{id}/pages/{page}` | Anyone with the link | One page of a paper as a picture with the reader's name, by the same link |
| POST `/documents` | Signed in | Start the upload of a private paper |
| GET `/me/documents` | Signed in | Own papers and their state |
| GET `/me/verifications` | Signed in | Own checks |
| POST `/me/verifications` | Signed in | Ask for a check of identity or registration, with a paper. A corrected number opens a new check, and the passed one keeps its own |
| DELETE `/media/{id}` | Signed in, also restricted | Remove a photo or file |
| PATCH `/media/{id}` | Signed in | Change its label, or say that it was edited |
| PUT `/offers/{id}/media/order` | Signed in | Put the photos in order |
| POST `/offers/{id}/media` | Signed in | Start the upload of a photo, video, tour or model |
| POST `/partner/uploads/{table}/{id}/complete` | A key of an office | Say that the whole photo has arrived, with a key |
| GET `/partner/uploads/{table}/{id}` | A key of an office | How many bytes of a photo arrived, with a key |
| PATCH `/partner/uploads/{table}/{id}` | A key of an office | Send the next part of a photo, with a key |
| GET `/staff/media/{id}/file` | Reviewer | A photo that waits or is hidden |
| POST `/staff/media/{id}/look` | Reviewer | Say whether a waiting photo is suitable |
| GET `/staff/pictures` | Reviewer | Photos and videos that wait for a person |
| POST `/uploads/{table}/{id}/complete` | Signed in | Finish an upload and send it for checks |
| GET `/uploads/{table}/{id}` | Signed in | How far an upload came, and where its next part goes |
| PATCH `/uploads/{table}/{id}` | Signed in | Send the next part, or say that the file store has it |

### Offers

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/capture/files` | Anyone | One photo or the video, as bytes. The place stands in the header `x-capture` |
| POST `/capture/open` | Anyone | What the holder of the link has to make, and what arrived already |
| POST `/capture/send` | Anyone | Finish. The link has then ended |
| POST `/imports/{id}/paper` | Signed in | Gives one ownership paper or power of attorney to every listing of the file that has none |
| POST `/imports/{id}/submit` | Signed in | Sends 50 drafts of the file for checking and names those that lack something. `more` says to ask again |
| POST `/me/consent-requests/{id}/price` | Signed in, also restricted | Say yes or no to a price outside the agreed range. Names the price that was seen |
| POST `/me/consent-requests/{id}/title` | Signed in | Send one's own ownership paper with the yes |
| POST `/me/consent-requests/{id}` | Signed in, also restricted | Say yes or no to a broker. A yes may name the lowest and highest price, else a tenth around the present one, and lasts six months |
| GET `/me/consent-requests` | Signed in | Brokers who name this person as the owner |
| POST `/me/deals/{id}/paper` | Signed in | Send a registered deed or agreement as proof of a deal |
| POST `/me/deals/{id}` | Signed in, also restricted | Yes or no, once, from the buyer or the seller |
| GET `/me/deals` | Signed in | Own deals as seller and as buyer, and how far the mark of a verified seller is |
| GET `/me/offers` | Signed in, also banned | Own offers with what is missing |
| POST `/me/sale-reports/{id}` | Signed in, also restricted | Say whether the property is sold or let. While other owners have not answered the reply has `ownersMustConfirm`, and the offers close with the last yes |
| GET `/me/sale-reports` | Signed in | Those questions |
| POST `/offers/{id}/authority` | Signed in | Send an ownership paper, or ask the owner for a yes |
| GET `/offers/{id}/buyers` | Signed in | The people who wrote about this listing, those who visited first |
| POST `/offers/{id}/capture/answer` | Signed in | The owner answers for the property with their account, when staff asked for new photos |
| GET `/offers/{id}/capture` | Signed in | Whether photos made on the spot are needed, why, and what was sent last |
| POST `/offers/{id}/capture` | Signed in | A new link for the camera page. The one before it ends |
| POST `/offers/{id}/close` | Signed in, also restricted | Sold, let or withdrawn |
| POST `/offers/{id}/confirm-availability` | Signed in | Still available |
| POST `/offers/{id}/list` | Signed in | Turn a claim into an ordinary draft, with its papers |
| GET `/offers/{id}/live-checks` | Signed in | The video check and site visit of an offer for land |
| POST `/offers/{id}/live-video/call` | Signed in | Call the reviewer at the agreed time |
| POST `/offers/{id}/live-video/cancel` | Signed in, also restricted | Cancel the video check |
| POST `/offers/{id}/live-video` | Signed in | Offer times for the video check |
| POST `/offers/{id}/papers` | Signed in | Add a paper of the state's checklist |
| GET `/offers/{id}/preview` | Signed in | The page as buyers will see it |
| PATCH `/offers/{id}/property` | Signed in | Correct the property while no one else shares it, or propose the change |
| POST `/offers/{id}/public-place` | Signed in | Say whether the exact place may be shown |
| POST `/offers/{id}/reopen` | Signed in | Back to a draft after closing |
| PUT `/offers/{id}/rooms` | Signed in | All kinds of room of a PG with price of a bed, deposit and free beds. No free bed hides the offer, a free one brings it back |
| POST `/offers/{id}/site-visits/cancel` | Signed in, also restricted | Cancel the visit of staff |
| POST `/offers/{id}/site-visits` | Signed in | Offer times for the visit of staff |
| POST `/offers/{id}/submit` | Signed in | Send for checks |
| GET `/offers/{id}` | Signed in, also banned | An own offer with checks, papers and photos |
| PATCH `/offers/{id}` | Signed in | Change price, terms or description |
| POST `/offers` | Signed in | Create a draft. It joins the property if that is known |
| DELETE `/properties/{id}/broker-consents/{offerId}` | Signed in, also restricted | Take a broker's offer down: any broker as the proven owner, otherwise one's own yes |
| POST `/properties/{id}/claim` | Signed in | Start to prove that a public property is one's own, without listing it |
| POST `/properties/{id}/other-offers/{offerId}/take-down` | Signed in, also restricted | The proven owner stops a broker at once, hides a representative until staff decide, or objects to a builder |
| GET `/properties/{id}/other-offers` | Signed in | For the proven owner: everybody else who offers the property |
| POST `/properties/match` | Signed in | Look whether the property is known already |
| GET `/staff/capture-files/{id}` | Reviewer | Open one of these photos or videos |

### Organisations

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/me/office-invites/{id}` | Signed in | Join the office that invites, or refuse |
| GET `/me/office-invites` | Signed in | Open invitations to the person's own number or email |
| POST `/offers/{id}/hand-over` | Signed in | A listing of the office and its chats go to a colleague |
| DELETE `/office/invites/{id}` | Signed in | Withdraw an invitation |
| POST `/office/invites` | Signed in | Invite a person by number or email. Whether they have an account is not told |
| DELETE `/office/members/{id}` | Signed in, also restricted | Leave, or remove a colleague. `to` takes over their listings and chats, else an owner. The last person closes the office |
| PATCH `/office/members/{id}` | Signed in | Role and rights of a colleague |
| GET `/office` | Signed in | The own office with its people, invitations and registrations, or null |
| PATCH `/office` | Signed in | Rename the office, until a registration of it is sent |
| POST `/office` | Signed in | Open an office. Needs an identity check |

### Partners

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/auth/office/callback` | Anyone | Return from the office's own account system. Signs in a member or invited person of that office only |
| GET `/auth/office/start` | Anyone | Sends the browser to the account system of the office with this proved domain |
| DELETE `/office/addresses/{id}` | Signed in, also restricted, with a fresh code | Stop events to an address. Owner or manager |
| GET `/office/addresses` | Signed in | Addresses for events and the events that failed. Owner or manager |
| POST `/office/addresses` | Signed in, with a fresh code | Add an address after it answers our test message. The signing secret is shown once |
| DELETE `/office/keys/{id}` | Signed in, also restricted, with a fresh code | End a key at once. Owner or manager |
| GET `/office/keys` | Signed in | Keys of the office. Owner or manager |
| POST `/office/keys` | Signed in, with a fresh code | Make a key with rights and an end date. Shown once. Owner or manager |
| POST `/office/sign-in/proof` | Signed in, with a fresh code | Look for the DNS record that proves the domain |
| DELETE `/office/sign-in` | Signed in, also restricted, with a fresh code | Remove the team sign-in |
| GET `/office/sign-in` | Signed in | The team sign-in of the office. Owner or manager |
| PUT `/office/sign-in` | Signed in, with a fresh code | Set the issuer, client and domain. Owner |
| GET `/partner/leads` | A key of an office | With a key. Enquiries of the office, names and states only. See 28 |
| POST `/partner/listings/{id}/close` | A key of an office | Close a listing as sold, let or withdrawn |
| POST `/partner/listings/{id}/confirm` | A key of an office | Say that a listing is still available |
| POST `/partner/listings/{id}/photos` | A key of an office | Start the upload of a photo |
| POST `/partner/listings/{id}/submit` | A key of an office | Send a draft for checking and publication |
| PATCH `/partner/listings/{id}` | A key of an office | Change the price, terms or facts of a listing |
| GET `/partner/listings/{reference}` | A key of an office | With a key. One listing by the partner's reference |
| GET `/partner/listings` | A key of an office | With a key. Listings of the office |
| POST `/partner/listings` | A key of an office | With a key. A draft listing, once for each reference, checked as on the site |

### Passkeys

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/auth/fresh/passkey/new` | Signed in, also banned | A question to the passkey, to confirm it is the same person |
| POST `/auth/fresh/passkey` | Signed in, also banned | The answer to it |
| POST `/auth/passkey-sessions/new` | Anyone | A question to a passkey, for sign-in |
| POST `/auth/passkey-sessions` | Anyone | Sign in with the answer. `PASSKEY_UNKNOWN` when that passkey was removed |
| DELETE `/auth/passkeys/{id}` | Signed in, also leaving, with a fresh code | Remove a passkey |
| POST `/auth/passkeys/new` | Signed in, also leaving, with a fresh code | Begin a new passkey |
| GET `/auth/passkeys` | Signed in | Own passkeys, with the site and the account as a password manager knows them |
| POST `/auth/passkeys` | Signed in, also leaving, with a fresh code | Save the new passkey |

### Places

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/budgets` | Anyone | For each city three usual prices for sale and rent, measured each day. Cities with fewer than 20 priced homes are left out |
| GET `/cities` | Anyone | The cities to choose from, those with the most properties first |
| GET `/districts` | Anyone | The states and their districts |
| GET `/localities/{id}/areas` | Anyone | Names of colonies, societies and sectors in this city that begin or sound like `q`, for the listing form |
| GET `/localities/{id}/prices` | Anyone | Asking prices by month, with the number of records |
| GET `/localities/{id}` | Anyone | A place with its counts and neighbours |
| GET `/localities` | Anyone | Suggestions of places, in Hindi, English and mixed spelling |
| POST `/map-loads` | Anyone | Ask whether the map may be opened. Counts towards the month's limit |
| GET `/map-names` | Anyone | Names of cities and colonies inside a part of our own map, at most 200 |
| GET `/place-steps` | Anyone | One step down from a place: what lies in it, with the way from the state. Without `in` the top |
| POST `/states/{code}/interest` | Signed in, also restricted | Tell me when this state opens |
| GET `/states` | Anyone | Which states are open, with their rules for the listing form |

### Projects

| Request | Who | Purpose |
| --- | --- | --- |
| DELETE `/offers/{id}/project/{list}/{item}` | Signed in | The builder removes a unit type, progress entry or registration |
| PUT `/offers/{id}/project/{list}/{item}` | Signed in | The builder changes one of them |
| POST `/offers/{id}/project/{list}` | Signed in | The builder adds one of them |
| GET `/offers/{id}/project` | Signed in | What the builder has told about the project |
| GET `/projects/{id}` | Anyone | One project: facts, unit types, latest progress, registrations and listed flats |
| GET `/projects/near` | Anyone | Projects near a pin, to pick one when a flat is listed |

### Properties

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/properties/{id}/corrections` | Signed in | Propose a correction of a property that several sellers share |
| GET `/properties/{id}/distances` | Anyone | Distance to chosen places |
| GET `/properties/{id}/history` | Anyone | Public history of price and state |
| GET `/properties/{id}/land-record` | Signed in | The saved land record, with source and date |
| GET `/properties/{id}/mine` | Anyone | Whether the reader has saved it. Counts the view, because the page itself is kept |
| GET `/properties/{id}/sellers` | Anyone | Sellers in the published order |
| GET `/properties/{id}` | Anyone | The public page of a property |

### Search

| Request | Who | Purpose |
| --- | --- | --- |
| GET `/localities/{id}/listings` | Anyone | What a page such as flats for sale in a place says: count, prices, near places and landmarks |
| GET `/me/comparison` | Signed in | Properties one compares |
| PUT `/me/comparison` | Signed in, also restricted | Set up to four properties to compare |
| DELETE `/me/saved/{id}` | Signed in, also restricted | Remove a saved property |
| PUT `/me/saved/{id}` | Signed in, also restricted | Save a property |
| GET `/me/saved` | Signed in | Saved properties |
| DELETE `/me/searches/{id}` | Signed in, also restricted | Delete a saved search |
| PATCH `/me/searches/{id}` | Signed in, also restricted | Rename it or change how often news come |
| GET `/me/searches` | Signed in | Saved searches |
| POST `/me/searches` | Signed in, also restricted | Save a search |
| GET `/properties/{id}/similar` | Anyone | Up to six public homes close in place, type, size and price, each with the reason |
| GET `/properties` | Anyone | Cards of up to a few named properties, for comparing without an account |
| GET `/search/facets` | Anyone | How many results each choice of the further filters would leave, up to the most a search lists |
| GET `/search/map` | Anyone | Points and groups for the map |
| GET `/search/words` | Anyone | How a search written in words is understood, as filters to send |
| GET `/search` | Anyone | Results by words, filters and map area, in the published order. When nothing has all words, `close` holds those that lack one |
| GET `/sitemap/{group}` | Anyone | One list of at most 10,000 addresses, with the date of the last change |
| GET `/sitemap` | Anyone | The names of those lists. Without demonstration properties and private owners |

### Staff

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/decisions/{id}/appeal` | Signed in, also banned | Ask for a second look at a decision about one's own photo, review or property. If the second reviewer changes it, the decision is undone |
| POST `/staff/access` | Reviewer | Open one private item for a named case, for a limited time. Not for a report or an order about oneself |
| POST `/staff/accounts/{id}/action` | Reviewer | Restrict a person, lift it, or ask for a ban or its end. To restrict someone of the staff or to lift it, an administrator asks and a second one approves |
| GET `/staff/accounts/{id}/payments` | Admin | Payments of a person, for a refund |
| POST `/staff/accounts/find` | Reviewer, Support | Find one person by exact contact, with a recorded reason |
| POST `/staff/approvals/{id}` | Reviewer | Approve or refuse what a colleague asked for, not about oneself or a property one sells |
| POST `/staff/areas/{id}/join` | Admin | Joins a learned area to another place of the same town. Old links and saved searches still find it, and its reviews move along |
| POST `/staff/areas/{id}/separate` | Admin | Takes a name out of an area it does not belong to |
| GET `/staff/areas` | Admin | Learned areas with their other names and number of properties |
| GET `/staff/audit` | Admin | Search the record of decisions |
| POST `/staff/authority/{id}/decision` | Reviewer | Pass or refuse a right to sell. A power of attorney needs its last day, a title may have one. `all` decides every listing the same paper was sent for. `approve` with the `mark` of the listing approves it too |
| POST `/staff/authority/{id}/revoke` | Reviewer | Withdraw a passed one |
| GET `/staff/authority/{id}` | Reviewer | One right to sell with its papers |
| POST `/staff/care/{id}/answer` | Support, Reviewer | Answer in writing, and close if nothing is left |
| POST `/staff/care/{id}/called` | Support, Reviewer | Whether the owner was reached, with a note for staff |
| POST `/staff/care/{id}/number` | Support, Reviewer | The number to call, only for the one who took the case. Each look is recorded |
| POST `/staff/care/{id}/report` | Support, Reviewer | It is a complaint: move it to the reports with their deadline |
| GET `/staff/care/{id}` | Support, Reviewer | One question with all that was written |
| PUT `/staff/cities/{id}/around` | Admin | Sets the places that people of a city also mean |
| GET `/staff/conversations/{id}/messages` | Reviewer | The part of a chat that a report is about, while the case is open |
| POST `/staff/corrections/{id}/decision` | Reviewer | Apply or refuse a proposed correction |
| POST `/staff/data-requests/{id}/complete` | Support | Apply or refuse a correction of personal data |
| POST `/staff/documents/{id}/refuse` | Reviewer | Refuse a paper everywhere it is used |
| POST `/staff/feedback/{id}/decision` | Support | Mark feedback as planned, done or closed, with a note |
| GET `/staff/figures` | Admin | Monthly figures for decisions, each for ten people or more |
| POST `/staff/held-messages/{id}/decision` | Reviewer | Release a message, which delivers it, or keep it back |
| POST `/staff/identity-samples/{id}/decision` | Reviewer | Look again at a pass that no person saw; a wrong one is withdrawn |
| POST `/staff/live-video/{id}/accept` | Reviewer | Take one of the offered times |
| POST `/staff/live-video/{id}/call` | Reviewer | Call the seller at that time |
| POST `/staff/live-video/{id}/cancel` | Reviewer | Cancel the appointment |
| POST `/staff/live-video/{id}/complete` | Reviewer | Pass or refuse, with what was seen |
| GET `/staff/live-video/{id}` | Reviewer | One video check |
| POST `/staff/matches/{id}/decision` | Reviewer | Say whether two properties are the same. Joining needs a second person |
| POST `/staff/media/{id}/action` | Reviewer | Hide, show or remove a photo |
| POST `/staff/merges/{id}/undo` | Reviewer | Take joined properties apart, with a second person |
| GET `/staff/merges` | Reviewer | Joined properties |
| POST `/staff/offers/{id}/action` | Reviewer | Pause, resume or remove an offer |
| POST `/staff/offers/{id}/capture` | Reviewer | Ask for new photos made on the spot, with a reason that the seller reads |
| POST `/staff/offers/{id}/decision` | Reviewer | Decide one check of an offer, or remove it. A check needs the `mark` of its queue row, and an old mark is refused with `CHANGED` |
| POST `/staff/offers/{id}/live-check` | Reviewer | Ask to see the land first, with a reason, where the state asks only when flagged |
| POST `/staff/offers/{id}/own-property` | Reviewer | Give an offer a property of its own, with a second person |
| GET `/staff/offers/{id}/summary` | Reviewer | Photos, place, price, checks and history of the seller, for one decision |
| POST `/staff/offers/{id}/text` | Reviewer | Take or refuse the new description of a public listing |
| POST `/staff/papers/{id}/decision` | Reviewer | Pass or refuse a paper of the checklist |
| POST `/staff/papers/{id}/revoke` | Reviewer | Withdraw a passed one |
| POST `/staff/passkey-resets` | Admin | Ask to remove the passkeys of a colleague who lost them |
| POST `/staff/place-imports/{id}/undo` | Admin | Take the places of a file back |
| GET `/staff/place-imports/{id}` | Admin | What a file of places would change |
| POST `/staff/place-imports/{id}` | Admin | Approve or refuse it. Not by the one who sent it |
| GET `/staff/place-imports` | Admin | Files of places |
| POST `/staff/place-imports` | Admin | Send a file of places and see what it would change |
| POST `/staff/place-reviews/{id}/action` | Reviewer | Hides or shows a review of a place, with a reason |
| GET `/staff/place-reviews/{id}` | Reviewer, Support | A review of a place, for a report or an appeal about it |
| POST `/staff/properties/{id}/action` | Reviewer | Freeze a disputed property or release it |
| GET `/staff/properties/{id}` | Reviewer, Support | All about a property: offers, checks, photos, reports and history |
| DELETE `/staff/queues/{name}/{id}/claim` | Staff | Give a case back |
| POST `/staff/queues/{name}/{id}/claim` | Staff | Take a case, for 20 minutes |
| GET `/staff/queues/{name}` | Staff | One work list, the most urgent first. Lists about listings can be sorted by price or age and limited to a city |
| GET `/staff/queues` | Reviewer, Support | How much waits in each list, without reports about oneself |
| POST `/staff/registrations/{id}/decision` | Reviewer | A RERA number was looked up again in the register of the state: it still holds, or it is withdrawn |
| GET `/staff/restrictions` | Reviewer | Restrictions that a second reviewer should look at |
| POST `/staff/reviews/{id}/action` | Reviewer | Hide or show a review or its reply |
| POST `/staff/roles/remove` | Admin | Ask to take a staff role away |
| POST `/staff/roles` | Admin | Ask to give a staff role |
| GET `/staff/search-misses` | Admin | Searches that were not understood, the most frequent first |
| POST `/staff/signals/{id}/decision` | Reviewer | Close a sign of unusual behaviour |
| GET `/staff/signals/review` | Admin | How often signals were wrong in three months, and who is hit more often |
| POST `/staff/signals/review` | Admin | Notes that the look was done |
| POST `/staff/site-visits/{id}/accept` | Reviewer | Take one of the offered times |
| POST `/staff/site-visits/{id}/cancel` | Reviewer | Cancel the visit |
| POST `/staff/site-visits/{id}/complete` | Reviewer | Pass or refuse, with position and photos from the place |
| POST `/staff/site-visits/{id}/confirm` | Reviewer | Confirm a position that was typed by hand, by a second reviewer |
| POST `/staff/site-visits/{id}/photos` | Reviewer | Add a photo taken on the visit |
| GET `/staff/site-visits/{id}/waiting` | Reviewer | What waits for that confirmation |
| GET `/staff/site-visits/{id}` | Reviewer | One site visit |
| POST `/staff/state-rules/proposals/{id}` | Admin | Approve or refuse opening or closing a state |
| GET `/staff/state-rules` | Admin | Rules of all states in all versions, with proposals and the number of people waiting |
| POST `/staff/state-rules` | Admin | Add a version. Opening or closing a state needs a second administrator |
| POST `/staff/uploads/{id}/approve` | Reviewer | Approves the chosen listings of one file, each as it was seen. If one changed, none is approved |
| GET `/staff/uploads/{id}` | Reviewer | The listings of one file that wait for approval, with what each still waits for |
| POST `/staff/verifications/{id}/decision` | Reviewer | Pass or refuse a check of a person. A risky one passes only after two different reviewers |
| POST `/staff/verifications/{id}/revoke` | Reviewer | Withdraw a passed one |

### Trust

| Request | Who | Purpose |
| --- | --- | --- |
| POST `/complaints/{number}/additions` | Anyone | Add words or files to a report until the decision |
| POST `/complaints/{number}/appeal` | Anyone with its code, or signed in, also banned | Ask for a second look at the decision. Only for the side the decision went against. A reporter without an account sends the report code |
| GET `/complaints/{number}` | Anyone with its code, or signed in, also banned | Follow a report, with its number and code or signed in |
| POST `/complaints` | Anyone. About a message: signed in | Report something |
| POST `/me/appeal` | Signed in, also banned | Ask for a second look at a ban or restriction |
| GET `/me/complaints` | Signed in, also banned | Own reports |
| POST `/offers/{id}/appeal` | Signed in, also banned | Ask for a second look at the removal of an own offer |
| POST `/staff/complaints/{number}/appeal-decision` | Reviewer | Decide an appeal. Not by the first reviewer, nor by a person the report concerns. What an order removed stays removed |
| POST `/staff/complaints/{number}/decision` | Reviewer | Decide a report, also for others that say the same. Not one about oneself |
| POST `/staff/complaints/{number}/lower` | Reviewer | Say that a report was marked as too urgent. Not one about oneself |
| POST `/staff/complaints/{number}/reply` | Reviewer, Support | Answer the reporter. Not of a report about oneself |
| GET `/staff/complaints/{number}` | Reviewer, Support | A report with its history and similar ones. Not one about oneself |

<!-- end of list -->

### Search engines

`GET /sitemap` lists public properties for the website's own `sitemap.xml`. Demonstration properties stay out.

### Health

`/health/live` says the program runs. `/health/ready` says it can reach the database and storage. Neither reveals details. `/metrics` gives counts for monitoring and answers only to `METRICS_TOKEN`.

## Live events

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

## Submitting an offer

1. The browser sends identity, pin, address, price and area to `/properties/match`.
2. The reply is `new`, `same` with the existing property, or `possible` with choices.
3. The browser creates the offer. The server repeats the match inside the transaction, because someone else may have submitted meanwhile.
4. The seller adds media and evidence, then submits.
5. Checks run in the background. The page shows each one as waiting, passed or needing action.
6. When all pass, the database allows the offer to go live.

# Switching on suppliers

Each is off in `settings.ts`, and there is no contract with any supplier. An adapter is added where the file named below builds its `supplierSlot`, and is named in the environment variable. Production refuses the stand-in and an unknown name. With the switch on and no adapter named, the feature is off.

## Identity supplier

Needed before `SWITCHES="identitySupplier=on"`:

1. A contract with a licensed supplier, with the place of processing.
2. An adapter for it: the `IdentitySupplier` interface of `identity-supplier.ts`, registered in `ADAPTERS` and named in `IDENTITY_SUPPLIER`. It verifies that a callback is from the supplier. Its keys go with the other secrets.
3. A reference in its answer that is the same for the same person and is not an identity number. Without it, several accounts of one person are not seen.
4. The consent text from a lawyer, in English and Hindi, in place of the placeholder, with a new version and `placeholder: false`. The lawyer also checks the explanation on the account page, which names what is sent and kept.
5. The address `/v1/identity-supplier/callback` given to the supplier.
6. A way for reviewers to look up a sampled pass at the supplier by its reference. The site keeps no name, number or picture from it.

The program does not start in production with the stand-in, with an unknown adapter, or with the switch on while the consent is a placeholder. With the switch on and no adapter named, everything goes to people.

Watch after switching on: the share of checks that need no reviewer (aim: 70 of 100), wrong passes among the sampled ones (aim: none), and the lines `identity supplier: down`, `slow` or `wrong` in the log. The way back is `identitySupplier=off`. Risky cases that are already open still need two reviewers.

## State registers

Needed before `SWITCHES="registers=on"`: permission for each register, an adapter (`StateRegister` in `rera-register.ts`, added with `useRegister`), and `registerLook: true` in the rules of that state. No state has it now. What was seen is kept one year and shown to the reviewer. It decides nothing by itself. Nothing reads a website.

## Land records

`landRecords`, `LAND_RECORD_SUPPLIER`, `land-record-supplier.ts`. Needed: permission or a licence for the records of each state, a contract with the place of processing, and an adapter for `LandRecordSupplier`. Names of owners are dropped on reading and are not kept. A reviewer asks from the land record form; a record that differs from the listing, is one of several, or is dated more than a year ago becomes a case. The way back is `landRecords=off`: only records typed by staff are shown.

## Registered prices

`registeredPrices`, `REGISTERED_PRICE_SOURCE`, `registered-prices.ts`. Needed: a licence for sums of registered sales and an adapter for `PriceSource`, which gives sums by village or locality code, never single sales. They are read once a day. Fewer than ten sales give no figure; a period that overlaps one already kept is not taken; a correction replaces the figure of its period, and hides it while fewer than ten sales are left. The way back is `registeredPrices=off`.

## Travel time and address hint

`travelTime`, `TRAVEL_TIME_SUPPLIER`, `travel-time.ts`. Needed: a contract with the map supplier whose terms allow road travel and keeping answers, and an adapter for `TravelSupplier` with `keepDays` as those terms say (30 at most). It gets a point rounded to about a hundred metres and the places near it, or a typed address, never who is asking. Answers are asked for again when they end. Landmarks come in the usual place file, with `source`, `licence` and `seen_on`. The way back is `travelTime=off`: straight lines only.

## Unknown places in a search

`PLACE_FINDER=google`, `place-finder.ts`. Needed: `MAP_SUPPLIER=google`, because the terms of Google forbid its results on another map, and `MAP_SERVER_KEY`, a second key that only this server may use and only for the Geocoding API. When somebody types "near" and a name that none of our listings has, Google is told that name and the city, never who asks. The position serves that one search and is not saved. Each lookup counts as one map of the month (`MAPS_PER_MONTH`). Without it the words are looked for in the listings of the city. Tried only against an invented answer.

## Codes by WhatsApp

1. Open a WhatsApp Business account in the name of the business, and add a number that is used for nothing else.
2. Make a template of the kind "authentication" with a button that copies the code, under one name in English (`en`) and Hindi (`hi`).
3. Set `WHATSAPP_PROVIDER=cloud`, `WHATSAPP_URL`, `WHATSAPP_TOKEN` (of a system user, so it does not end) and `WHATSAPP_TEMPLATE` in `site.env`, and `WHATSAPP_PROVIDER=cloud` in `web.env`. Restart the API and the website.
4. So that a number without WhatsApp gets its SMS at once and not after 30 seconds: set `WHATSAPP_APP_SECRET` (from the settings of the app) and `WHATSAPP_VERIFY` (a long word of your own), then enter `https://<site>/v1/whatsapp/notices` with that word as the webhook of the app, and subscribe to `messages`.
5. Meta receives the mobile number and the code. Name it in the privacy notice first, and check where it stores them.

The requests follow Meta's published format and were tried against a stand-in only, never with a real account.

## Payments

`payment-company.ts` is the one place that talks to a payment company: payment page, state of a payment, refund, list of a day, and the message signed on the bytes as they came. The adapter for Razorpay (`payment-razorpay.ts`) uses its payment links and was written from its public documentation. It was tested against a copy of their answers, not yet with their test keys. There is also a stand-in, which production refuses.

To switch on with Razorpay: `PAYMENT_COMPANY=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `PAYMENT_SECRET` (the secret of the webhook), `TAX_NUMBER`, `TAX_ADDRESS` and `SWITCHES=payments=on`. The webhook address is `/v1/payments/notices` with the events `payment_link.paid`, `refund.processed` and `refund.failed`. Try it with test keys first: pay, pay twice, refund. Then set prices and the first day under Fee for listings, or switch adverts on.

A plan begins when it is paid. A payment whose message is lost is asked for, a second payment of the same order goes back, and an order cancelled before the money came is paid back. A refused advert is paid back, an ended one what it did not use. A plan that is paid back in full ends at once, by staff or for a missed promise, and an advert whose listing is no longer live is not taken: money already under way goes back. Refunds are sent every five minutes, also with the switch off; after five refusals an admin decides under Money. Each day the list of the company is laid beside ours.

Invoices and credit notes have numbers without gaps, one row for the tax year (invoice_series), and are never changed. The first payment of a new year gets number 1. The tax percent for adverts (18) in settings.ts needs the word of an accountant, as does whether an advert's budget may count as a price with tax.

## Calls to ordinary phones

In a chat where calls are allowed, a button rings the phone of the caller and then that of the other. The supplier shows both a number of its own, lent for this call. Our answers and logs hold no number, and nothing is recorded. The worker gives the call to the supplier within five seconds, because the web server may not read a number.

The rules are those of the other calls: permission, block, identity, quiet hours. The clock looks at each call every five seconds, so a block ends it within that time, and asks for the lent number back until the supplier confirms. A call ends after 15 minutes. One person may make 10 calls a day, all together 300 (settings.ts), because each one costs money.

To switch on: an adapter in `phone-calls.ts`, `PHONE_CALL_SUPPLIER` and `SWITCHES=phoneCalls=on`. The contract has to say that the supplier does not record and how long it keeps both numbers.

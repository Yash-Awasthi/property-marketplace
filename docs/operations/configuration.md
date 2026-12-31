# Configuration

Settings come only from the environment. `apps/server/src/env.ts` checks them, and `deploy/site.env.example` shows a full set. Development needs none. Production refuses to start with a development key, password or inbox, or without a sender, scanner, log and backup folder, a person to warn and an HTTPS address.

## Main settings

| Setting | Where | For |
| --- | --- | --- |
| `SITE_NAME`, `SITE_URL` | Website and server | The name on every page, and the public address |
| `API_URL` | Website, at build and run time | Where the API answers |
| `MAP_SUPPLIER`, `MAP_KEY` | Website, at build time | The map of the public site |
| `DATABASE_URL` and its neighbours | Server | One login for the API and one for the worker, members of `marketplace_app` and `marketplace_worker` |
| `OWNER_DATABASE_URL` | `manage` only | Migrations, backup and restore |
| `DATA_KEY`, `HASH_KEY` | Server | Encryption of contacts and papers. Made by `manage keys` |
| `PROXY_HOPS` | Server | Number of own proxies in front of the API |
| `TURN_URLS`, `TURN_SECRET` | Server | The relay for calls |
| `SWITCHES` | Server | Features on or off, such as `calls=off,scans=off` |

## Server commands

Run each as `pnpm --filter server <command>`.

| Command | What it does |
| --- | --- |
| `api`, `worker` | The two programs |
| `manage keys` | Prints new secret keys |
| `manage migrate` | Creates or updates the database |
| `manage prepare` | Starting places and rules, on an empty database |
| `manage admin <number>` | Makes the first administrator, once |
| `manage backup-keys` | Prints a backup key pair. Run it on another computer |
| `manage backup`, `manage restore` | Writes and reads an encrypted backup |
| `manage rotate` | Writes contacts and papers again with a new key |

## Map

Ordinary OpenStreetMap tiles do not show India's border as the government does. [A guide from a map vendor](https://maps.guru/blog/india-map-boundary-compliance) says a wrong border can be an offence under the Criminal Law (Amendment) Act 1961. So our own map leaves out the borders and the names of regions that OpenStreetMap has, and draws the lines of India and its states from the outlines of the Survey of India. It is off on the public site until the lawyer has confirmed pictures of the border at each zoom level. Until then the pages show lists only.

On your own computer, pages show our own map when it lies in `.data/map`, and otherwise a plain grid. With both files there, India is shown. The map is too large for the repository. `pnpm demo` gets Chhattisgarh by itself. For `pnpm dev`, or for all of India, get it once:

```sh
pnpm map          # Chhattisgarh, about 230 MB
pnpm map india    # the whole country, about 5.5 GB
```

The script cuts it from the daily map of [Protomaps](https://maps.protomaps.com/builds) with the program `pmtiles`, which it downloads and checks. When that cannot be reached, it takes the copy of Chhattisgarh from our [release](https://github.com/Yash-Awasthi/property-marketplace/releases). Delete the file to get a newer one. On a server `deploy/map.sh` does the same.

Letters and signs from [basemaps-assets](https://github.com/protomaps/basemaps-assets), and the lines of India and its states, lie in `apps/web/map`. The lines and the lists of districts and tehsils in `public/map-areas` are made by `node tools/map-areas.mjs <sources> map` in `apps/web`, from these files:

| File | From |
| --- | --- |
| `subdistricts.csv` | The official list of the Local Government Directory, [as collected each day](https://github.com/ramSeraph/opendata/releases/tag/lgd-latest) |
| `local.csv` | [An older list with names in the local language](https://gist.github.com/planemad/b2195c7feb506f8436659f36da1e58af) |
| `sub.geojson` | [Outlines of tehsils](https://bharatlas.com/view/lgd_subdistricts), CC0 |
| `states.geojson` | [Outlines of states by the Survey of India](https://bharatlas.com/view/soi_states) |
| `geonames/IN.txt` | [GeoNames](https://download.geonames.org/export/dump/), CC BY 4.0, for tehsils younger than the outlines |

The published outlines of tehsils are of December 2023, older than the official list. So a second step joins the villages that the list gives to a tehsil now, and adds the outlines of districts and states. Ground without a village goes to the nearest tehsil that was cut from the same older one, so in towns and forests such an edge is approximate, and the page says so. A tehsil with too few village shapes, or in separate pieces, gets no edge of its own and shows that of its district. Run it in `apps/web`, always after the first step:

```sh
7z x -so LGD_Villages.geojsonl.7z | node tools/area-outlines.mjs <sources>
```

| File | From |
| --- | --- |
| `LGD_Villages.geojsonl.7z` | [Outlines of villages](https://github.com/ramSeraph/indian_admin_boundaries/releases/tag/villages), CC0 |
| `subdistricts.csv`, `villages.csv` | The [official lists](https://github.com/ramSeraph/opendata/releases/tag/lgd-latest) of the same day |
| `tehsils.geojsonl` | `LGD_Subdistricts.geojsonl` from the [older outlines](https://github.com/ramSeraph/indian_admin_boundaries/releases/tag/subdistricts), CC0 |
| `states.geojsonl` | `SOI_States.geojsonl` from the [outlines of states](https://github.com/ramSeraph/indian_admin_boundaries/releases/tag/states) |

## Switches

An administrator can also turn adverts on and off under Switches, and set the first day of the fee under Fee for listings. Both are off at first.

<!-- list: switches. Written by scripts/check-docs.mjs, only the last column by hand -->

| Switch | Start | What it does |
| --- | --- | --- |
| `wordsCaste` | On | Listings that name a caste wait for a reviewer |
| `wordsReligion` | On | The same for religion |
| `wordsRegion` | On | The same for region |
| `wordsFood` | On | The same for food |
| `wordsMarital` | On | The same for family and marriage |
| `maskedAadhaar` | Off in production | Accepts Aadhaar cards with covered numbers, until a lawyer has answered only for trying out |
| `calls` | On | Calls in the browser |
| `exactPin` | On | Shows the exact place. Off: every page shows the centre of the locality |
| `pgForWhom` | On | Say and filter whether a PG is for women, for men or for everyone. The lawyer has still to confirm it |
| `capture` | On | The first three listings of a seller, all land and flagged listings need photos made on the spot. Staff can ask also when it is off |
| `holdMessages` | On | Chat messages with contacts, or that lead to a deal outside the site, are not delivered. Off: they arrive with a warning |
| `messageModel` | Off | A language model reads what the fixed rules let through. Off until its supplier is settled. It needs `MESSAGE_MODEL_KEY` |
| `approval` | On | A person approves each listing of a seller who is not verified. Off: public as soon as the checks pass |
| `pictureCheck` | Off | A model looks for unsuitable pictures before they are public |
| `peopleLookFirst` | Off | A person looks at every new picture first |
| `publicPages` | On | The website keeps answers for public pages for five minutes, and a change drops them. Works only when `REFRESH_SECRET` is set |
| `jobAvailability` | On | Asks sellers whether offers are still available, and hides those without an answer |
| `jobAlerts` | On | Alerts for saved searches |
| `jobSignals` | On | Looks for unusual behaviour |
| `jobPrices` | On | Works out asking prices by locality |
| `jobTrustReport` | On | Counts the trust report |
| `bulkImport` | On | Upload of many listings |
| `jobPriceNotices` | On | Tells people about new prices of what they saved |
| `convertMedia` | On | Makes smaller copies of pictures and videos |
| `scans` | On | Takes 3D scans |
| `partners` | On | Keys and events for the programs of offices |
| `identitySupplier` | Off | Identity checks by a company |
| `registers` | Off | Asks the RERA register of a state |
| `landRecords` | Off | Asks a source for official land records |
| `registeredPrices` | Off | Prices of registered sales |
| `travelTime` | Off | Travel distance and time |
| `payments` | Off | Taking money |
| `phoneCalls` | Off | Calls to ordinary phones without showing the numbers |

<!-- end of list -->

## Suppliers

Each outside service sits behind one small interface, with a free stand-in for development. A supplier is added where the file named below builds its `supplierSlot`, and is named in the environment. Production refuses the stand-in and an unknown name. With the switch on and no supplier named, the feature stays off.

| Part | Until it is there | Waits for |
| --- | --- | --- |
| Codes by WhatsApp, SMS and email | Codes appear on the sign-in page, in development only | An approved WhatsApp Business account, a registered SMS sender, an email service |
| Payments | Listing is free | A contract with a payment company |
| Map on the public site | Lists only | The lawyer's yes to pictures of the border at each zoom level |
| Calls | Direct between browsers. Some networks fail, and each side can learn the other's internet address | A server for the relay |
| Calls to ordinary phones | Not shown | A licensed telephony provider |
| Identity checks by a company | Staff look at each paper | A licensed identity provider |
| RERA registers, land records | Staff enter a record with its source | A licence for each |
| Registered prices, travel time | Asking prices, straight lines | A licence, or a contract with the map supplier |
| Chat language model | Fixed rules only | A key, and a check of where it works |
| State rules, legal pages | Listings of the state stay drafts | A lawyer |

### Identity supplier

Needed before `SWITCHES="identitySupplier=on"`:

1. A contract with a licensed supplier, with the place of processing.
2. An adapter for it: the `IdentitySupplier` interface of `identity-supplier.ts`, registered in `ADAPTERS` and named in `IDENTITY_SUPPLIER`. It verifies that a callback is from the supplier. Its keys go with the other secrets.
3. A reference in its answer that is the same for the same person and is not an identity number. Without it, several accounts of one person are not seen.
4. The consent text from a lawyer, in English and Hindi, in place of the placeholder, with a new version and `placeholder: false`. The lawyer also checks the explanation on the account page, which names what is sent and kept.
5. The address `/v1/identity-supplier/callback` given to the supplier.
6. A way for reviewers to look up a sampled pass at the supplier by its reference. The site keeps no name, number or picture from it.

The program does not start in production with the stand-in, with an unknown adapter, or with the switch on while the consent is a placeholder. With the switch on and no adapter named, everything goes to people.

Watch after switching on: the share of checks that need no reviewer (aim: 70 of 100), wrong passes among the sampled ones (aim: none), and the lines `identity supplier: down`, `slow` or `wrong` in the log. The way back is `identitySupplier=off`. Risky cases that are already open still need two reviewers.

### State registers

Needed before `SWITCHES="registers=on"`: permission for each register, an adapter (`StateRegister` in `rera-register.ts`, added with `useRegister`), and `registerLook: true` in the rules of that state. What was seen is kept one year and shown to the reviewer. It decides nothing by itself. Nothing reads a website.

### Land records

`landRecords`, `LAND_RECORD_SUPPLIER`, `land-record-supplier.ts`. Needed: permission or a licence for the records of each state, a contract with the place of processing, and an adapter for `LandRecordSupplier`. Names of owners are dropped on reading and are not kept. A reviewer asks from the land record form; a record that differs from the listing, is one of several, or is dated more than a year ago becomes a case. The way back is `landRecords=off`: only records typed by staff are shown.

### Registered prices

`registeredPrices`, `REGISTERED_PRICE_SOURCE`, `registered-prices.ts`. Needed: a licence for sums of registered sales and an adapter for `PriceSource`, which gives sums by village or locality code, never single sales. They are read once a day. Fewer than ten sales give no figure; a period that overlaps one already kept is not taken; a correction replaces the figure of its period, and hides it while fewer than ten sales are left. The way back is `registeredPrices=off`.

### Travel time and address hint

`travelTime`, `TRAVEL_TIME_SUPPLIER`, `travel-time.ts`. Needed: a contract with the map supplier whose terms allow road travel and keeping answers, and an adapter for `TravelSupplier` with `keepDays` as those terms say (30 at most). It gets a point rounded to about a hundred metres and the places near it, or a typed address, never who is asking. Answers are asked for again when they end. Landmarks come in the usual place file, with `source`, `licence` and `seen_on`. The way back is `travelTime=off`: straight lines only.

### Unknown places in a search

`PLACE_FINDER=google`, `place-finder.ts`. Needed: `MAP_SUPPLIER=google`, because the terms of Google forbid its results on another map, and `MAP_SERVER_KEY`, a second key that only this server may use and only for the Geocoding API. When somebody types "near" and a name that none of our listings has, Google is told that name and the city, never who asks. The position serves that one search and is not saved. Each lookup counts as one map of the month (`MAPS_PER_MONTH`). Without it the words are looked for in the listings of the city.

### Codes by WhatsApp

1. Open a WhatsApp Business account in the name of the business, and add a number that is used for nothing else.
2. Make a template of the kind "authentication" with a button that copies the code, under one name in English (`en`) and Hindi (`hi`).
3. Set `WHATSAPP_PROVIDER=cloud`, `WHATSAPP_URL`, `WHATSAPP_TOKEN` (of a system user, so it does not end) and `WHATSAPP_TEMPLATE` in `site.env`, and `WHATSAPP_PROVIDER=cloud` in `web.env`. Restart the API and the website.
4. So that a number without WhatsApp gets its SMS at once and not after 30 seconds: set `WHATSAPP_APP_SECRET` (from the settings of the app) and `WHATSAPP_VERIFY` (a long word of your own), then enter `https://<site>/v1/whatsapp/notices` with that word as the webhook of the app, and subscribe to `messages`.
5. Meta receives the mobile number and the code. Name it in the privacy notice first, and check where it stores them.

### Codes that a phone fills in

With `SMS_CODE_LINE=on` an SMS with a code ends in the line `@<site> #<code>`. Android and iPhones then offer the code on our site, and on no other. The line is a part of the registered text, so:

1. Set it in `site.env` and run `manage sms-texts`. Register the two new texts of `sign_in_code` with the SMS sender. Until they are approved, set it back to `off`, or the networks drop every code.
2. Enter the numbers of the new templates in `SMS_TEMPLATES`, set it to `on` and restart the API.

The Hindi text then takes two messages, and costs twice as much.

### Payments

`payment-company.ts` is the one place that talks to a payment company: payment page, state of a payment, refund, list of a day, and the message signed on the bytes as they came. The adapter for Razorpay (`payment-razorpay.ts`) uses its payment links.

To switch on with Razorpay: `PAYMENT_COMPANY=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `PAYMENT_SECRET` (the secret of the webhook), `TAX_NUMBER`, `TAX_ADDRESS` and `SWITCHES=payments=on`. The webhook address is `/v1/payments/notices` with the events `payment_link.paid`, `refund.processed` and `refund.failed`. Try it with test keys first: pay, pay twice, refund. Then set prices and the first day under Fee for listings, or switch adverts on.

A plan begins when it is paid. A payment whose message is lost is asked for, a second payment of the same order goes back, and an order cancelled before the money came is paid back. A refused advert is paid back, an ended one what it did not use. A plan that is paid back in full ends at once, by staff or for a missed promise, and an advert whose listing is no longer live is not taken: money already under way goes back. Refunds are sent every five minutes, also with the switch off; after five refusals an admin decides under Money. Each day the list of the company is laid beside ours.

Invoices and credit notes have numbers without gaps, one row for the tax year (invoice_series), and are never changed. The first payment of a new year gets number 1. The tax percent for adverts (18) in settings.ts needs the word of an accountant, as does whether an advert's budget may count as a price with tax.

### Calls to ordinary phones

In a chat where calls are allowed, a button rings the phone of the caller and then that of the other. The supplier shows both a number of its own, lent for this call. Our answers and logs hold no number, and nothing is recorded. The worker gives the call to the supplier within five seconds, because the web server may not read a number.

The rules are those of the other calls: permission, block, identity, quiet hours. The clock looks at each call every five seconds, so a block ends it within that time, and asks for the lent number back until the supplier confirms. A call ends after 15 minutes. One person may make 10 calls a day, all together 300 (settings.ts), because each one costs money.

To switch on: an adapter in `phone-calls.ts`, `PHONE_CALL_SUPPLIER` and `SWITCHES=phoneCalls=on`. The contract has to say that the supplier does not record and how long it keeps both numbers.

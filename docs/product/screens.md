# Screens

Every page, menu and tab. The rules behind them are in [overview.md](overview.md). The lists are compared with the code by `node scripts/check-docs.mjs`, which is part of `pnpm check`.

## Navigation

`/` sends the visitor to `/en` or `/hi` by the language of the browser. Every page has a switch to the same page in the other language. The header is the same for everyone. It says Sign in or My account, with the number of unread notices, and shows a mark on a restricted account. Seven menus (Buy, Rent, PG, Projects, Prices and tools, Services, List your property) open lists of ready searches and pages, also without JavaScript. Escape or a click elsewhere closes them. On a phone they are one list under Menu, and Search, Saved, List, Messages and Account stay in a bar at the bottom. The staff pages, the listing form and the capture page have no bar. The footer adds the emergency numbers 112 and 1930.

<!-- list: menus. Written by scripts/check-docs.mjs, only the last column by hand -->

| Address | Where | Name and target |
| --- | --- | --- |
| `/search` | Header | Search, in the bar at the bottom of a phone |
| `/account/saved` | Header | Saved, in the bar at the bottom of a phone |
| `/list` | Header, Footer | List a property: the listing form |
| `/account/messages` | Header | Messages, in the bar at the bottom of a phone |
| `/account` | Header | My account, in the header and in the bar at the bottom of a phone |
| `/search?intent=buy` | Footer | Buy: search for homes, land and shops for sale |
| `/search?intent=rent` | Footer | Rent: the same for rent |
| `/projects` | Footer | Projects: list of new projects |
| `/commercial` | Footer | Commercial: shops, offices and buildings |
| `/prices` | Footer | Prices, in the footer Prices by locality |
| `/tools` | Footer | Tools: loan payment, cost of buying, area, estimate |
| `/listing-prices` | Footer | What a listing costs |
| `/guides` | Footer | Guides |
| `/rera` | Footer | Check RERA |
| `/trust` | Footer | Trust report |
| `/legal/ranking` | Footer | How results are ordered |
| `/help` | Footer | Common questions, and how to reach customer care |
| `/report` | Footer | Report a problem, or follow a report |
| `/feedback` | Footer | Tell us what you think. It carries the address of the page it was opened from |
| `/legal/terms` | Footer | Terms |
| `/legal/privacy` | Footer | Privacy |
| `/legal/fair` | Footer | The yearly check for dark patterns, with its certificate |
| `/legal/grievance` | Footer | Complaints policy |

<!-- end of list -->

```mermaid
flowchart LR
  Home --> Search --> Property
  Home --> Projects --> Property
  Home --> Prices --> Locality --> Search
  Property --> Seller[Seller profile]
  Property -->|sign in| Messages --> Visit --> Review
  Home --> List[List a property] -->|sign in| Offer[My offers] --> Property
  Home --> Account[My account] -->|staff only| Staff[Staff work]
```

Staff work is reached by a button on the first page of the account. No menu names it. The pages for appeal, shared visits, stopped changes and expert requests are reached by a link in a message or notice.

## Pages

<!-- list: pages. Written by scripts/check-docs.mjs, only the last column by hand -->

### In English, and the same under /hi

| Address | Who | What it holds |
| --- | --- | --- |
| `/en/account/<path>` | Signed in | My account, with the tabs listed below |
| `/en/advertise` | Anyone | How a local business puts an advert here, what it costs and what is not accepted. An empty place for adverts leads to it |
| `/en/appeal` | Anyone | Why an account is restricted or banned, which offers were removed, and the appeal. Its content needs a sign-in, which a banned person can do |
| `/en/back-soon` | Anyone | Shown in place of every page while `MAINTENANCE` is on, with the answer 503 |
| `/en/business/<id>` | Anyone | One local business: what it offers, website, public phone number, place |
| `/en/capture` | Anyone | Camera at the property for whoever has the link: three photos, one video of 20 seconds, position of each |
| `/en/commercial` | Anyone | Commercial property for rent and for sale, and what to ask before leasing |
| `/en/compare` | Anyone | Up to four properties side by side. A shared link names them, otherwise those of the account |
| `/en/expert-request` | Anyone | A lawyer or surveyor reads one request and accepts or declines. Needs the link of the message |
| `/en/feedback` | Anyone | A rating from 1 to 5 and a text about the site. For a complaint it points to the report page |
| `/en/guides` | Anyone | How to check land, rent safely and notice fraud |
| `/en/help` | Anyone | Answers on listing, checks, payment, refund and sign-in, then customer care with email, hours and grievance officer |
| `/en/in/<place>` | Anyone | Listings of one kind in one place, such as `/en/in/flat-for-sale/<place>`: count, prices, near places. For search engines from five listings on |
| `/en/legal/<doc>` | Anyone | `terms`, `privacy`, `ranking`, `fair` and `grievance`. Drafts, which production does not show |
| `/en/list` | Anyone | The listing form. After the first step it asks to sign in |
| `/en/listing-prices` | Anyone | What a listing costs, from when, and how money goes back. Says that it is free while the fee is off |
| `/en/locality/<id>` | Anyone | Facts of a place, asking prices by month, links to its listings, what residents say, own review |
| `/en/places` | Anyone | Choose a place by steps, from the state down to a village or locality, with the number of properties. Linked from the search |
| `/en/prices` | Anyone | Asking prices by locality for sale or rent and by type, from 30 records on |
| `/en/projects/<id>` | Anyone | One project: unit types to compare, plans, progress, registrations, flats listed in it |
| `/en/projects` | Anyone | Projects, all, ready or being built, with price from, builder and RERA number |
| `/en/property/<id>` | Anyone | One property with all its sellers |
| `/en/report` | Anyone | Report something, or follow a report by number and code |
| `/en/rera` | Anyone | What RERA is, official state sites, what to compare, how to complain |
| `/en/search` | Anyone | Filters, map and results |
| `/en/seller/<id>` | Anyone | A seller: checks, public offers, reviews after visits |
| `/en/services` | Anyone | Local businesses that advertise now, by category and name. Linked from the adverts |
| `/en/shared-visit/<token>` | Anyone | Time, place and first name of a planned visit, for someone trusted. Ends after the visit |
| `/en/sign-in` | Anyone | Code to a mobile number or email, or a passkey, which the field also offers where one was used before. New people give a name. With WhatsApp switched on the code goes there first, an SMS follows when WhatsApp says that the number does not have it and is offered after 30 seconds, and numbers from abroad work |
| `/en/site.webmanifest` | Anyone | Lets a phone put the site on the home screen |
| `/en/staff/<path>` | Signed in | Staff work, listed below. People without a staff role are refused |
| `/en/stop-change/<token>` | Anyone | Stops a change of mobile number or email, from the old one |
| `/en/tools` | Anyone | Loan payment (`#emi`), cost of buying (`#cost`), area converter (`#area`), estimate of the asking price (`#value`) |
| `/en/trust` | Anyone | Monthly figures of checks, removals, reports and appeals |
| `/en` | Anyone | Home |

### Without a language

| Address | Who | What it holds |
| --- | --- | --- |
| `/` | Anyone | Sends to `/en` or `/hi` |
| `/404` | Anyone | A page that does not exist |
| `/500` | Anyone | A fault of the server |
| `/next-page.json` | Anyone | Tells the browser which next page it may fetch early |
| `/page-report` | Anyone | Browsers report faults and broken page rules here. It is only counted and logged |
| `/refresh` | Anyone | The worker says which kept pages are out of date. Needs a secret |
| `/robots.txt` | Anyone | Rules for search engines |
| `/share-picture` | Anyone | The picture beside a shared link |
| `/sitemap.xml` | Anyone | The list of lists for search engines |
| `/sitemaps/<name>` | Anyone | One of those lists |
| `/v1/<path>` | Anyone | Passes requests on to the API ([requests](../engineering/api.md)) |

<!-- end of list -->

On every page: a window for incoming calls when signed in, and an offer to put the site on the home screen, only after a useful act such as saving a search.

### Home

![Home page](../images/home.webp)

Buy or rent, type and place, with a drawn map of land. Then, each only when it has something to show: recent homes for sale and rent, new projects, browsing by type, popular localities, commercial property, tools, what this device looked at last, and short explanations of sellers, checks, safety, land and listing.

### Search

![Search with the map](../images/search.webp)

- One box reads a sentence in English, Hindi or both and turns it into filters.
- Main fields: buy or rent, place, type, lowest and highest price, bedrooms. A place name that exists more than once shows the others with their district.
- More filters: seller role, area, exact bedrooms, bathrooms, furnishing, floor, age, parking, facing, ready or being built, offered since, seen by our staff, no brokerage. For a PG: people in one room and meals. Each choice shows how many results it leaves.
- Map with groups, search in the part shown, a drawn area, and a distance around a point (5 km at first, at most 100). It needs a map key. Without one the page shows the list.
- Above the first page of results, in every order: at most three sponsored places, which are paid for and take turns, then at most three that an administrator suggested. They match every filter and carry their label. The order below is the same without them.
- Order: best checked, newest, price or area up or down, most viewed. The default order is explained at `/legal/ranking`.
- Each filter is shown as a chip and can be removed. An empty result names the filter that removes most. When no property has all typed words, those that lack one word follow under a heading that says so.
- 20 results on a page. A search can be saved, with alerts at once, daily, weekly or never.

### Property

![A property with its sellers](../images/property.webp)

1. Title, address, area, last confirmation, and how many accounts opened it. An account counts once however often it comes back; the seller and visitors who are not signed in do not count. Prices, with links to the loan and cost tools. Save, compare, share.
2. Photos, video, 360 views, 3D models and scans, floor plans and tours.
3. Key facts, then links to the parts of the page.
4. Sellers. The owner whose papers were checked comes first and is marked, then more checks passed, then the latest confirmation: name, office, role, rating, usual time to answer, price, the brokerage the buyer pays or none, all costs, checks that open to say what was looked at, papers given and reviewed, description, contact, report. Without a proven owner there is a link to claim the property.
5. All facts, and for land the boundary, the numbers and who may buy.
6. Map, nearby places with distances, and the distance to a place the reader types.
7. Land record, for signed-in readers.
8. History of price and state.
9. What to do before paying, and a report button. Similar properties follow.

A disputed property says that new contact is paused. A property with no offer left keeps a short page for 90 days without address, photos or map. A flat number is shown only in the chat, once both sides have agreed to a visit.

### Prices

![Asking prices by district](../images/prices.webp)

### Listing form

![First step of the listing form](../images/list.webp)

Three steps, kept on the device while typing. The pin, the boundary and the numbers of the property are not kept.

| Step | Asks for |
| --- | --- |
| 1. What | Sale or rent, type, role of the seller |
| 2. Where | Locality from the list, address, PIN code, pin on the map |
| 3. Which one | Khasra, ULPIN, unit or municipal number, area, bedrooms, boundary, facts of the type, and the yes to show the exact place to everyone |

Types: plot, farmland, project, house, flat, whole building, shop or office, PG or hostel. If the property is known already, the seller joins it. If one looks alike, the seller says whether it is the same. After that the draft is on the page of the offer, where the rest is added.

**PG or hostel.** For rent only, by the owner or by an operator whose lease allows it. The form asks for meals, laundry, cleaning, internet and the hour at which the house closes. Its kinds of room stand on the page of the offer: people in one room, price of a bed, deposit and free beds. The price that people see is the lowest with a free bed, and it says "a bed". With no free bed the listing is hidden until the seller changes that. A PG appears only in searches for a PG. The same house can also be for sale.

The yes to the exact place is compulsory. An offer without it cannot be sent, also for a home that is lived in. Flat numbers stay private.

## Account

<!-- list: account. Written by scripts/check-docs.mjs, only the last column by hand -->

| Address | Tab | What one can do there |
| --- | --- | --- |
| `/account` | Notices | Read notices, answer whether an offer is still available, go to listing, search and staff work |
| `/account/offers` | My offers | All own offers and those of the office, by words and state, results of 12 weeks. One offer opens with everything below |
| `/account/claim` | My property | Is this your property: what a claim is for and what it needs. The claim itself opens as one entry of My offers |
| `/account/messages` | Messages | Chats by person and state. One chat holds messages, files, calls, visits, block and report |
| `/account/leads` | Enquiries | Enquiries of buyers by state and colleague, notes, reminders, download |
| `/account/visits` | Visits | Coming and past visits, whether they took place, reviews written and received |
| `/account/deals` | Deals | Was it sold or let: questions to answer, proof by a paper, and how many deals are missing for the mark of a verified seller |
| `/account/saved` | Saved | Saved searches with how often to be told, saved properties |
| `/account/requests` | Broker requests | For owners: say yes or no to a broker with the lowest and highest price, answer a price outside it, send the ownership paper, take the yes back, answer whether it was sold |
| `/account/reports` | Reports | Own reports with state, deadline and answers, one appeal |
| `/account/places` | Places of listings | Paid places with their last days, how often each listing stood above the results, listings that need one, the whole price before paying, sponsoring, changing the listing and getting money back. In the menu only once a first day is set |
| `/account/business` | Advertise a business | The own business, its adverts with views and clicks, and a form for a new one, with a picture or a video of at most 30 seconds that never plays by itself. A click opens a website, a call or a WhatsApp chat. Customer care can be asked to check the count of a day. In the menu only while adverts are on |
| `/account/care` | Customer care | Ask in writing and read the answers. Owners can ask for a call |
| `/account/experts` | Lawyers and surveyors | Ask a listed lawyer or surveyor, see the answers. A payment to this site is named |
| `/account/payments` | Payments | Payments, invoices, and adverts for a property from before. Off today |
| `/account/office` | Office | Open or join an office, people and their rights, invitations, registrations of the office |
| `/account/import` | Many listings at once | Upload a table and pictures, test it, start it, take it back. For a building or society: one paper for all rows, and one press that sends every complete listing for checking |
| `/account/partners` | Own programs | Keys for programs, addresses for events, team sign-in |
| `/account/settings` | Settings | Look of the site on this device (light, black, or as the device is set), name, quiet hours, language, mobile number and email, identity check, notices, consents, passkeys, where one is signed in, nominee, copy of the data, correction, deletion |

<!-- end of list -->

Lawyers and surveyors shows only when one is listed, and Payments only when fees or adverts are on. Places of listings shows once a first day of the fee is set. Many listings at once and Own programs are reached from the page of the office. Uploading many listings also works without an office.

### One offer

![One offer in the account](../images/offer.webp)

| State | What the seller can do |
| --- | --- |
| Every open one | Preview, change price, terms and description, add media, send proof and papers, withdraw |
| Draft | Correct the address and pin, see what is missing, send for checks |
| Checking | See each check with its reason, book the video call or visit for land |
| Live | See views and enquiries of 30 days, confirm, mark sold or let, ask for a correction of shared facts |
| Paused | Confirm that it is available. If staff paused it: appeal |
| Closed or expired | Open it again as a draft |
| Removed | Read why, appeal once |

A builder also keeps unit types, progress and registrations of a project here. An offer of an office can be handed to a colleague.

### Messages

![A chat](../images/chat.webp)

- Text and files up to 20 MB. At most 30 messages a minute.
- A message with a phone number, email, link or account elsewhere is not delivered, also in Hindi words or split over several messages. The same holds for one that offers property not listed here or asks to continue outside the site. The sender reads why, and can edit it or ask a reviewer. The first message of a chat is refused in the form instead. A link to this site, prices, areas, khasra numbers, PIN codes and times pass.
- After three such messages in 30 days a reviewer looks at all of them, and three that were rightly kept back become a case under Unusual behaviour.
- A picture or PDF with a contact or a QR code is refused with the reason. There is no review for files: the sender covers the number and sends it again.
- Warnings appear for fees before a visit, one-time codes, QR payments and every file. These messages are delivered.
- Voice and video in the browser, with recording on the own device when both agree. Not in the other's quiet hours, unless both allowed calls.
- Enquiries is the seller's list of these chats, with a state, notes and reminders that the buyer never sees, and a file to download.

### Notices

Six subjects: security, messages, visits, own offers, saved searches, reports. Each can come on the site, in the browser, by email and by SMS. Security cannot be turned off. SMS is on at first only for security and visits.

## Staff work

An empty list for campaigns, second looks at passes and differing land records is not shown. One person takes a case for 20 minutes, and nobody else can decide it meanwhile. The lists of listings, descriptions, papers, video calls and visits can be sorted by price or age and limited to a city.

<!-- list: staff. Written by scripts/check-docs.mjs, only the last column by hand -->

### Work lists

| Page | Who, besides an administrator | What is done there |
| --- | --- | --- |
| `/staff/complaints` Reports | Reviewer, Support | Reports, nearest deadline first. Support answers, a reviewer decides |
| `/staff/appeals` Appeals | Reviewer | A second look by someone who did not decide first |
| `/staff/care` Customer care | Support, Reviewer | Answer questions, call owners who asked for it, move a complaint to the reports |
| `/staff/held-messages` Messages kept back | Reviewer | Messages not delivered whose sender asked for a look or had several, and samples the program was unsure about |
| `/staff/listings` Listings to approve | Reviewer | Photos, map, price against the usual one, open checks and history of the seller on one page, then approve or refuse. Also one in twenty listings of verified sellers, and those of a seller who lost the mark. Listings of one uploaded file can be approved together, except those that still wait for another check |
| `/staff/texts` New descriptions | Reviewer | The new description of a public listing beside the old one |
| `/staff/offers` Offers | Reviewer | Pin, words, tribal land, answers about ownership, RERA, rival owners and copied pictures that the program was not sure of |
| `/staff/matches` Same property? | Reviewer | Two properties that look alike, side by side with map and photos |
| `/staff/verifications` Identity and registration | Reviewer | Identity cards, broker, business and project registrations |
| `/staff/identity-samples` Look again at passes | Reviewer | Passes that only a company gave, looked at again |
| `/staff/registrations` Look again at RERA numbers | Reviewer | Numbers of brokers and projects with open listings that nobody has looked up for 90 days. The listings stay public meanwhile |
| `/staff/authority` Right to offer | Reviewer | Ownership papers, powers of attorney, project certificates, consents of owners. A paper sent for many listings of one seller can be decided once for all |
| `/staff/papers` Checklist papers | Reviewer | Papers that buyers ask for, such as deed, B-1 or tax receipt |
| `/staff/signals` Unusual behaviour | Reviewer | Odd prices, repeated messages, accounts that may be one person |
| `/staff/live-video` Live video | Reviewer | Accept a time, call the seller, fill in what was seen |
| `/staff/site-visits` Site visits | Reviewer | Accept a time, give position and at least 2 photos from the place |
| `/staff/corrections` Corrections | Reviewer | Proposed changes of shared facts, with the old and new boundary |
| `/staff/approvals` Second approval | Reviewer | Requests of colleagues that need a second person |
| `/staff/data-requests` Data requests | Support | Corrections of personal data and nominees |
| `/staff/feedback` Feedback | Support | What visitors wrote about the site, oldest first, with the page: planned, done or closed |
| `/staff/fee-calls` Paid days that end | Support | Sellers whose paid days end within 10 days or ended lately, to call them |
| `/staff/campaigns` Campaigns | Reviewer | Adverts that wait. Empty while adverts are off |
| `/staff/businesses` Businesses that advertise | Admin | Businesses that wait for approval, and approved ones whose website was not looked at for 30 days |
| `/staff/place-reviews` Reviews of places | Reviewer | Reviews of localities that wait |
| `/staff/land-records` Land record differs | Reviewer | Official record and listing differ |

### Tools

| Page | Who, besides an administrator | What is done there |
| --- | --- | --- |
| `/staff/pictures` Pictures waiting | Reviewer | 3D files, tours and pictures that the program was not sure of |
| `/staff/disputed` Visit answers differ | Reviewer | Buyer and seller say different things about a visit |
| `/staff/land-record` Land record | Reviewer | Enter an official record with its source |
| `/staff/orders` Legal orders | Reviewer | Orders of courts and authorities, with the time left |
| `/staff/joined` Joined properties | Reviewer | Joined properties, and the request to separate them |
| `/staff/people` People | Reviewer, Support | Find a person. Reviewers restrict and ask for a ban, administrators also change roles, reset passkeys and refund |
| `/staff/professionals` Lawyers and surveyors | Admin | Add, change and take off lawyers and surveyors |
| `/staff/top` Top of the results | Admin | What stands above the results: add a property as suggested or sponsored, change the label, the days or the order, take it down. Paid places are listed beside them |
| `/staff/listing-fees` Fee for listings | Admin | The price table and the first day of the fee |
| `/staff/rules` State rules | Admin | Every rule of a state in versions, opening and closing a state |
| `/staff/places` Places | Admin | Bring in localities and landmarks from a file, take a file back |
| `/staff/signal-review` Signals looked at | Admin | How often signals were wrong, and who is hit more often |
| `/staff/incidents` Incidents | Admin | A leak or attack: report times, affected people, message to them |
| `/staff/security-log` Security log | Admin | Sign-ins and refused steps of one person, with a reason |
| `/staff/money` Money | Admin | Refunds that are stuck, differences with the payment company |
| `/staff/numbers` Numbers | Admin | Monthly figures of listings, answers, visits, refunds and checks |
| `/staff/audit` Audit | Admin | Every staff action, by person, action or item |
| `/staff/switches` Switches | Admin | Adverts, on or off, and each of their places: beside the page, in the page, and a window on the first page |

<!-- end of list -->

`/staff/property/<id>` opens from every case: all offers, checks, photos, reports and the history of one property. There a reviewer can freeze it, pause or remove an offer, withdraw a check, hide a photo or review, and answer its reports.

## Design rules

1. Show evidence, not slogans. A badge opens to say what was checked and when.
2. Put price, place and availability first on every property.
3. Ask for one thing at a time, and save as the person types.
4. Never show a number, claim or count that is not real.
5. Work on a phone first. Hindi text gets room to grow and is not cut off.
6. Be calm about risk: say what may be wrong and what to do.
7. Pages can be zoomed from 50% to 200%.
8. Every list, calendar, tip and player is our own (`apps/web/src/own`), and each press answers at once: a bar while it works, then a tick or a cross.

| State of a screen | Behaviour |
| --- | --- |
| Loading | Layout appears at once, with space kept for content |
| Empty | Says why and what to do next |
| Slow | After 3 seconds, says it is still working |
| Offline | Keeps typed text, shows what is not yet sent |
| Error | Plain reason, safe retry, request number for support |
| Not allowed | Says what is needed, without exposing private facts |
| Changed elsewhere | Shows the newer version and keeps the person's text |

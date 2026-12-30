# The site today: roles, pages and options

What is built now, read from the code on 30 December 2026. What is planned is in [the future plans](future-plans.md) and is not mixed in here. Section 13 names what is missing or switched off.

The lists of menus, pages, tabs, staff pages, checks and switches are compared with the code by `node scripts/check-docs.mjs`, which is part of `pnpm check`. The other sections are written by hand. Numbers come from `apps/server/src/settings.ts`.

## 1. Roles

There is one kind of account. A person is a buyer or a seller by what they do, not by a choice at sign-up. One account can own a home, sell another as a broker and look for a third.

| Role | How a person gets it | What it is for |
| --- | --- | --- |
| Visitor | Opens the site | Search, read, compare, report a listing |
| Signed in, or buyer | A code to an Indian mobile number or an email, a name, and the statement of being 18 or over | Chat, calls, visits, saving, alerts |
| Owner | Chosen for each listing | Offers an own property |
| Representative | Chosen for each listing | Offers for an owner, with a power of attorney |
| Broker | Chosen for each listing | Offers with the owner's consent |
| Builder | Chosen for each listing | Offers projects and own units |
| Office owner, manager, member | Opens an office or accepts an invitation | Shared listings, chats and figures of a firm |
| Program of an office | A key made by the owner or a manager of the office | Listings in, enquiries out ([28](28-partner-interface.md)) |
| Lawyer or surveyor | An administrator adds them to a list. They have no account for this and answer by a link | Help with papers and measuring |
| Support | Two administrators | Answers reports, corrects personal data |
| Reviewer | Two administrators | Decides checks, listings, reports, restrictions |
| Administrator | The first two at the server, further ones by two administrators | Everything of a reviewer and support, and the settings |

The operator of a PG is the representative of the owner, with a lease that allows a PG. A local advertiser is any account that registered a business.

## 2. What each role may do

### Visitors, buyers and sellers

| Action | Visitor | Signed in | Seller, for own offers |
| --- | --- | --- | --- |
| Search, map, filters, property and locality pages, prices, tools, guides | Yes | Yes | Yes |
| Compare up to four properties | Yes, on this device | Yes, kept in the account | Yes |
| Measure the distance to an own place | Yes | Yes | Yes |
| Report a listing, photo, person or review | Yes, with a number and a code to follow it | Yes, also a message, and with files | Yes |
| Save properties and searches, get alerts | No | Yes | Yes |
| Read the saved land record of a property | No | Yes | Yes |
| Contact one chosen seller | No | Yes, 10 new chats on the first day, then 50 a day | Not about an own offer |
| Call in the browser | No | With a confirmed mobile number, when both allow it. The seller can ask for an identity check too | With a passed identity check |
| Propose, accept and share a visit | No | Yes. A confirmed visit needs the same proof as a call | Yes |
| Review a seller | No | Once for each completed visit | Can reply once |
| Review a locality | No | Yes, 5 a month | Yes |
| List a property | The first step of the form, then sign-in | Yes | Yes |
| Ask a lawyer or surveyor | No | Yes, when one is listed | Yes |
| Appeal a decision | A report made with a code | Yes, once for each decision | Yes |

### Proof that each kind of seller needs

Every seller needs a passed identity check, also for a free listing.

| Seller | Proof of the person or firm | Proof for the property |
| --- | --- | --- |
| Owner | None besides identity | Ownership paper: registered deed, B-1 or municipal tax receipt |
| Representative | None besides identity | Power of attorney with its last day, and the ownership paper |
| Broker | RERA agent registration, for every property | The owner's yes, and the owner's own ownership paper, passed. For an owner without a phone or email: one file with a signed letter, the identity card and the ownership paper, for six months at most, a price within a tenth, and only while no proven owner has an account |
| Builder | Business registration, and for a project its RERA registration | Project: the RERA certificate. Other property: the ownership paper |

A broker names the owner's mobile number or email. The owner gets a message, signs in with that contact and answers under Broker requests. The request ends after 30 days, and one owner gets at most 3 a day. The owner sends the ownership paper there. The broker cannot open it.

A yes covers this one broker and offer, a range of prices (a tenth around the price is filled in) and six months. In the last month the broker can ask again. A price outside the range waits for the owner, and the old one stays public until then. Only a broker can ask the buyer for brokerage, and must state it, or 0, before the offer is sent in.

An owner who lists nothing can claim the property from its page, with the same two proofs. A proven owner, with a listing or a claim, sees everybody else who offers the property:

| Who offers it | What the owner can do |
| --- | --- |
| Broker | Take the offer down at once, whichever joint owner agreed to it |
| Representative | Hide the offer at once. A reviewer then checks that the power of attorney has ended |
| Builder | Object. The offer stays until a reviewer has read the contract |
| Another owner | Nothing here. Two proofs that do not fit together freeze the property |

The owner of a claim can also mark the property sold, or turn the claim into a listing.

### Offices

An office is of a broker, a builder or a company, with up to 100 people. A person is in one office at a time. Staff of this site cannot be in one. What a person lists as a broker or builder belongs to the office. What they list as an owner or representative stays their own.

| Action | Owner | Manager | Member |
| --- | --- | --- | --- |
| Work with the office's listings, chats, figures | Always | Always | Only with the right given: listings and chats at first yes, figures no |
| Invite and remove members, set their rights | Yes | Yes | No |
| Invite, remove or make managers | Yes | No | No |
| Hand a listing and its chats to a colleague | Any | Any | Own |
| Keys and addresses for programs | Yes | Yes | No |
| Rename the office, set up team sign-in | Yes | No | No |

The last owner cannot give up the role while others are there. Whoever leaves passes listings and chats on. When the last person leaves, the office closes.

### Staff

Each needs a passkey: a session started with a code opens no staff page. Nobody decides about their own account, a property they sell or a report about them.

| Action | Support | Reviewer | Administrator |
| --- | --- | --- | --- |
| Find a person by exact number, email or id, with a recorded reason | Yes | Yes | Yes |
| Look at a property with its offers, checks and history | Yes | Yes | Yes |
| Read reports and answer the reporter | Yes | Yes | Yes |
| Correct personal data, read a nominee | Yes | No | Yes |
| Decide reports, appeals and all checks | No | Yes | Yes |
| Open a private paper or the reported part of a chat, for a named case and 30 minutes | No | Yes | Yes |
| Restrict a person | No | Yes | Yes |
| Record and carry out legal orders | No | Yes | Yes |
| Places, state rules, fees, switches, roles, money, incidents, security log, audit | No | No | Yes |
| Take over a case that a colleague holds | No | No | Yes |

### What needs two different people

| Action | Who asks | Who approves |
| --- | --- | --- |
| Joining two properties, separating them, giving an offer its own property | Reviewer | Another reviewer |
| Ban, end of a ban | Reviewer | Administrator |
| Restriction of a colleague, or its end | Administrator | Another administrator |
| Giving or taking a staff role, resetting a passkey | Administrator | Another administrator |
| Opening or closing a state, a file of places | Administrator | Another administrator |
| Ending a removal by legal order | Reviewer | Administrator |
| Keeping a restriction, an appeal, a visit whose position was typed by hand, a risky identity check | The first reviewer | A different reviewer |

An administrator counts as a reviewer in this table. Two active administrators always stay: the last two cannot lose the role. With one person alone no state can be opened, so nothing can be published.

## 3. States of an account

| State | How it comes | What still works |
| --- | --- | --- |
| Active | At sign-up | Everything of its roles |
| Restricted | A reviewer, or three upheld reports about payment messages. A second person looks at it within 48 hours | Reading, open chats and visits, saving, closing own offers, answering brokers, appeal. No new offer, chat, visit or call. Public offers are paused and come back afterwards |
| Leaving | The person asked to delete the account. Signing in within 7 days stops it | Reading, passkeys and privacy choices. Offers are hidden at once |
| Banned | Two people | A one-day session for the appeal and the own data. Offers are removed, each with its own appeal |

## 4. Navigation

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
| `/rera` | Footer | Check RERA |
| `/guides` | Footer | Guides |
| `/trust` | Footer | Trust report |
| `/listing-prices` | Footer | What a listing costs |
| `/help` | Footer | Common questions, and how to reach customer care |
| `/feedback` | Footer | Tell us what you think. It carries the address of the page it was opened from |
| `/report` | Footer | Report a problem, or follow a report |
| `/legal/terms` | Footer | Terms |
| `/legal/privacy` | Footer | Privacy |
| `/legal/ranking` | Footer | How results are ordered |
| `/legal/fair` | Footer | The yearly check for dark patterns, with its certificate |
| `/legal/grievance` | Footer | Complaints policy |

<!-- end of list -->

How the pages hang together:

```text
Home
├─ Search ── Property ── Seller profile
│               ├─ Contact ── sign in ── Messages ── call, visit, review
│               ├─ Locality ── reviews, price trend, type pages (/in/...)
│               ├─ Project, land record, similar properties
│               └─ Save, Compare, Share, Report
├─ Projects ── Project ── Property
├─ Commercial, Prices ── Locality, Tools, Guides, Check RERA, Trust report
├─ List a property ── sign in ── My offers ── one offer ── public page
└─ My account ── Notices and the tabs of section 6
                    └─ Staff work, only for staff (section 7)
```

Staff work is reached by a button on the first page of the account. No menu names it. The pages for appeal, shared visits, stopped changes and expert requests are reached by a link in a message or notice.

## 5. Pages

<!-- list: pages. Written by scripts/check-docs.mjs, only the last column by hand -->

### In English, and the same under /hi

| Address | Who | What it holds |
| --- | --- | --- |
| `/en/account/<path>` | Signed in | My account, with the tabs of section 6 |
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
| `/en/sign-in` | Anyone | Code to a mobile number or email, or a passkey. New people give a name. With WhatsApp switched on the code goes there first, an SMS follows when WhatsApp says that the number does not have it and is offered after 30 seconds, and numbers from abroad work |
| `/en/site.webmanifest` | Anyone | Lets a phone put the site on the home screen |
| `/en/staff/<path>` | Signed in | Staff work, section 7. People without a staff role are refused |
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
| `/next-page.json` | Anyone | Tells the browser which next page it may fetch early ([18-speed.md](18-speed.md)) |
| `/page-report` | Anyone | Browsers report faults and broken page rules here. It is only counted and logged |
| `/refresh` | Anyone | The worker says which kept pages are out of date. Needs a secret |
| `/robots.txt` | Anyone | Rules for search engines |
| `/share-picture` | Anyone | The picture beside a shared link |
| `/sitemap.xml` | Anyone | The list of lists for search engines |
| `/sitemaps/<name>` | Anyone | One of those lists |
| `/v1/<path>` | Anyone | Passes requests on to the API ([07](07-api.md)) |

<!-- end of list -->

On every page: a window for incoming calls when signed in, and an offer to put the site on the home screen, only after a useful act such as saving a search.

### Home

Buy or rent, type and place, with a drawn map of land. Then, each only when it has something to show: recent homes for sale and rent, new projects, browsing by type, popular localities, commercial property, tools, what this device looked at last, and short explanations of sellers, checks, safety, land and listing.

### Search

- One box reads a sentence in English, Hindi or both and turns it into filters.
- Main fields: buy or rent, place, type, lowest and highest price, bedrooms. A place name that exists more than once shows the others with their district.
- More filters: seller role, area, exact bedrooms, bathrooms, furnishing, floor, age, parking, facing, ready or being built, offered since, seen by our staff, no brokerage. For a PG: people in one room and meals. Each choice shows how many results it leaves.
- Map with groups, search in the part shown, a drawn area, and a distance around a point (5 km at first, at most 100). It needs a map key. Without one the page shows the list.
- At most three places above the first page of results: sponsored ones, which are paid for and take turns, then ones that an administrator suggested. They match every filter and carry their label. The order below is the same without them.
- Order: best checked, newest, price or area up or down. The default order is explained at `/legal/ranking`.
- Each filter is shown as a chip and can be removed. An empty result names the filter that removes most. When no property has all typed words, those that lack one word follow under a heading that says so.
- 20 results on a page. A search can be saved, with alerts at once, daily, weekly or never.

### Property

1. Title, address, area, last confirmation. Prices, with links to the loan and cost tools. Save, compare, share.
2. Photos, video, 360 views, 3D models and scans, floor plans and tours.
3. Key facts, then links to the parts of the page.
4. Sellers. The owner whose papers were checked comes first and is marked, then more checks passed, then the latest confirmation: name, office, role, rating, usual time to answer, price, the brokerage the buyer pays or none, all costs, checks that open to say what was looked at, papers given and reviewed, description, contact, report. Without a proven owner there is a link to claim the property.
5. All facts, and for land the boundary, the numbers and who may buy.
6. Map, nearby places with distances, and the distance to a place the reader types.
7. Land record, for signed-in readers.
8. History of price and state.
9. What to do before paying, and a report button. Similar properties follow.

A disputed property says that new contact is paused. A property with no offer left keeps a short page for 90 days without address, photos or map. A flat number is shown only in the chat, once both sides have agreed to a visit.

### Listing form

Three steps, kept on the device while typing. The pin, the boundary and the numbers of the property are not kept.

| Step | Asks for |
| --- | --- |
| 1. What | Sale or rent, type, role of the seller |
| 2. Where | Locality from the list, address, PIN code, pin on the map |
| 3. Which one | Khasra, ULPIN, unit or municipal number, area, bedrooms, boundary, facts of the type, and the yes to show the exact place to everyone |

Types: plot, farmland, project, house, flat, whole building, shop or office, PG or hostel. If the property is known already, the seller joins it. If one looks alike, the seller says whether it is the same. After that the draft is on the page of the offer, where the rest is added.

**PG or hostel.** For rent only, by the owner or by an operator whose lease allows it. The form asks for meals, laundry, cleaning, internet and the hour at which the house closes. Its kinds of room stand on the page of the offer: people in one room, price of a bed, deposit and free beds. The price that people see is the lowest with a free bed, and it says "a bed". With no free bed the listing is hidden until the seller changes that. A PG appears only in searches for a PG. The same house can also be for sale.

The yes to the exact place is compulsory. An offer without it cannot be sent, also for a home that is lived in. Flat numbers stay private.

## 6. Account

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
| `/account/settings` | Settings | Name, quiet hours, language, mobile number and email, identity check, notices, consents, passkeys, where one is signed in, nominee, copy of the data, correction, deletion |

<!-- end of list -->

Lawyers and surveyors shows only when one is listed, and Payments only when fees or adverts are on. Places of listings shows once a first day of the fee is set. Many listings at once and Own programs are reached from the page of the office. Uploading many listings also works without an office.

### One offer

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

## 7. Staff work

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
| `/staff/listing-fees` Fee for listings | Admin | The price table, the first day of the fee, and the listings suggested above the results |
| `/staff/rules` State rules | Admin | Every rule of a state in versions, opening and closing a state |
| `/staff/places` Places | Admin | Bring in localities and landmarks from a file, take a file back |
| `/staff/signal-review` Signals looked at | Admin | How often signals were wrong, and who is hit more often |
| `/staff/incidents` Incidents | Admin | A leak or attack: report times, affected people, message to them |
| `/staff/security-log` Security log | Admin | Sign-ins and refused steps of one person, with a reason |
| `/staff/money` Money | Admin | Refunds that are stuck, differences with the payment company |
| `/staff/numbers` Numbers | Admin | Monthly figures of listings, answers, visits, refunds and checks |
| `/staff/audit` Audit | Admin | Every staff action, by person, action or item |
| `/staff/switches` Switches | Admin | Adverts, on or off |

<!-- end of list -->

`/staff/property/<id>` opens from every case: all offers, checks, photos, reports and the history of one property. There a reviewer can freeze it, pause or remove an offer, withdraw a check, hide a photo or review, and answer its reports.

## 8. Life of an offer

```text
draft ── checking ── live ── closed (sold, let, withdrawn)
            ▲          │
            │          ├── checking   a check no longer holds
            └─ paused ─┘   not confirmed, account restricted, state closed, or by staff
                 └── expired   30 days later
removed   by staff, with one appeal
```

It becomes public when every check has passed. The last one, `approval`, is a person who looks at the whole listing. The seller sees how long that usually took in the last four weeks, once there are 20 decisions.

**What changes later.** On a public listing a new description or picture waits for a reviewer, and what was approved stays. A price more than 20% from the approved one is a case under Unusual behaviour, and the listing stays public. A new place or size hides it until it is approved again, unless a reviewer decided about that correction.

**Verified seller.** Three confirmed deals with different buyers, one of them proven by a registered deed or agreement, and no upheld report about a false listing since. A buyer's yes counts when the visit was arranged and completed here and the phone number is checked. Linked accounts do not count. The mark is shown beside the seller and opens to say what it means. New listings then do not wait, except land and listings with an open signal. For 14 days after a changed phone number or email they wait again. An upheld report takes the mark, also one about a chat message, and a person looks again at what is public. Only deals after it count from then on. The report is deleted after a year, and its date stays with the account so that this holds.

**Was it sold?** When closing, the seller can name the buyer from the chats of that listing, and the buyer is asked once. Two weeks after a completed visit both sides are asked once. Silence changes nothing. If the buyer says yes and the seller no, the listing is paused and a reviewer looks.

<!-- list: checks. Written by scripts/check-docs.mjs, only the last column by hand -->

| Check | Until it passes | What it asks, and who decides |
| --- | --- | --- |
| `identity` | Not published. When public: hidden | Is this person who they say? A reviewer, by an identity card. 24 months |
| `role` | Not published. When public: hidden | Broker or business registration, valid now. A reviewer. Owners and representatives need none |
| `authority` | Not published. When public: hidden | The right to offer: ownership paper, power of attorney, consent or project certificate. A reviewer |
| `location` | Not published. When public: hidden | Pin within 1 km of the edge of the locality, drawn boundary within 25% of the stated area. The program, else a reviewer. More than 10 km is refused at once |
| `duplicate` | Not published. When public: hidden | No open question whether it is the same as another property. A reviewer, and a second one to join them |
| `media` | Not published. When public: hidden | Enough real photos, none copied from another property. The program, else a reviewer |
| `words` | Not published. When public: hidden | No contacts, no wishes about caste, religion, region, food or family, no promise about the title. The program, else a reviewer |
| `tribal_land` | Not published. When public: hidden | The seller said that no tribal owner ever held it. Otherwise a reviewer |
| `ownership` | Not published. When public: hidden | For a sale: all owners agree, no owner has died, and there is no case or dispute. Any other answer, also "I do not know", goes to a reviewer. A loan is only shown |
| `rera` | Not published. When public: hidden | A project has a passed registration. Five small plots within a year are held: from one khasra, or side by side within 300 metres with the same parent number or the same seller, office or owner. A reviewer, whose yes for a plot stays when the next one comes |
| `live_video` | Not published. When public: hidden | Land only: a video call in which the seller walks the boundary. A reviewer. 12 months |
| `site_visit` | Not published. When public: hidden | Land only: staff go there. A reviewer. The state's rules say which of the two are needed, or neither until something is flagged, and both when they say nothing. 12 months |
| `capture` | Not published. When public: hidden | Photos and a video made on the spot, near the pin. Needed for new sellers, all land, flagged listings and when staff ask. The program, else a reviewer |
| `dispute` | Not published. When public: stays, new contact stops | Nobody else has proved to own it. Two proven owners freeze the property, unless a reviewer saw both names on one paper. A reviewer |
| `approval` | Not published. When public: hidden | Do photos, place and price fit together? A reviewer, after the other checks or together with the ownership paper. Not needed for a verified seller, except for land and listings with an open signal. A new place or size asks again, and so does a listing that is sent again with other words or photos |

<!-- end of list -->

- A changed price does not start a new check. A new description, answer on tribal land or ownership, photo, pin, area or boundary does.
- Availability is asked 12 days after the last confirmation. Without an answer the offer is hidden on day 14, at the earliest 48 hours after the question, and ends 30 days later.
- When an owner with a passed title marks it sold or let, all offers of that kind close. When a broker does, the broker's own closes and the owner who agreed is asked. Without an answer within 7 days nothing more closes, and every other seller is asked whether the property is still available. The third report of a seller that owners denied goes to a reviewer.
- When several people own it together and one marks it sold, the others are asked, and nobody new can make contact until they have answered. The offers close with the last yes.
- A sale ends every title of the old owner, and every yes to a broker and power of attorney built on it. A new listing needs a new paper. When the sale fell through, the owner opens the offer again within 30 days and a reviewer decides whether the old paper counts. Letting ends nothing.
- **Photos made on the spot.** Needed for the first three listings of a seller, for all land, for a listing with an open signal, and for a seller with an upheld report about a false listing. Of all others one in twenty. A listing that is already public is asked only when staff do it. The seller opens a link on a phone at the property or sends it to somebody there, who needs no account. The page takes at least three photos and a video of 20 seconds in which a number is said aloud, each with position and time. Only the camera is offered, never the gallery. Made within 250 m of the pin, and more for a large field, it passes. Farther away a reviewer decides. The reviewer sees it with the photos, the map and the distances on one page.
- **Something looks wrong.** A reviewer can ask for new photos with a reason. The listing is hidden until they are there. An owner then also confirms that the property is theirs and that a false answer closes the account.
- **False photo.** A picture that was reported as false says that it is being checked, once one person with a checked identity or two others reported it. If the report is upheld, the next listings of the seller need photos made on the spot again.
- Pictures and videos are public as soon as the program has checked type, malware, copied photos and written numbers. Whether they are suitable is not looked at. A report takes a bad one back.

## 9. Chats, calls and visits

- A chat belongs to one buyer and one seller's offer. The office of the seller reads and answers with its own names. It closes when the offer has ended and nobody has written for 90 days.
- Text and files up to 20 MB. At most 30 messages a minute.
- A message with a phone number, email, link or account elsewhere is not delivered, also in Hindi words or split over several messages. The same holds for one that offers property not listed here or asks to continue outside the site. The sender reads why, and can edit it or ask a reviewer. The first message of a chat is refused in the form instead. A link to this site, prices, areas, khasra numbers, PIN codes and times pass.
- After three such messages in 30 days a reviewer looks at all of them, and three that were rightly kept back become a case under Unusual behaviour.
- A picture or PDF with a contact or a QR code is refused with the reason. There is no review for files: the sender covers the number and sends it again.
- Warnings appear for fees before a visit, one-time codes, QR payments and every file. These messages are delivered.
- Voice and video in the browser, with recording on the own device when both agree. Not in the other's quiet hours, unless both allowed calls.
- A visit is proposed by one side and accepted by the other. Afterwards both say whether they met. Different answers go to a reviewer.
- Anyone can block a person: chats, calls and visits between them stop.
- Enquiries is the seller's list of these chats, with a state, notes and reminders that the buyer never sees, and a file to download.

## 10. Notices

Six subjects: security, messages, visits, own offers, saved searches, reports. Each can come on the site, in the browser, by email and by SMS. Security cannot be turned off. SMS is on at first only for security and visits.

## 11. Limits

| Subject | Limit |
| --- | --- |
| Media of one offer | 50 photos, 10 floor plans, 30 panoramas, 5 videos, 5 360 videos, 3 models, 3 scans, 5 tours |
| Photos needed | 1 for land, 3 for a building |
| Size of one file | Photo and plan 25 MB, panorama 50 MB, video 300 MB, model 200 MB, scan 100 MB, paper 20 MB |
| Storage of one account | 3 GB, or 10 GB after an identity check, and 1 GB a day |
| Upload of many listings | 500 rows in a file, 50 listings a day, 500 once earlier ones passed |
| Reports | Answered within 48 hours and decided within 7 days. Intimate content, impersonation and accounts of children 2 hours, illegal content 36 hours |
| Validity of checks | Identity 24 months, business, video call and visit 12 months, registrations until their own end |
| Session | 30 days |

## 12. Switches

The settings of the server hold these. An administrator can also turn the adverts on and off, on the page Switches, and set the first day of the fee for listings on its own page. All are off at first.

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
| `pgForWhom` | On | Say and filter whether a PG is for women, for men or for everyone. Off until the lawyer agrees |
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

## 13. Not there today

- **Off until a supplier or decision:** payment, automatic identity checks, RERA registers, official land records, registered prices, travel time, calls to ordinary phones. Until then staff do the checks by hand, and the rest is not shown.
- **Built, but not what the plan needs:** the rules of the first state ask for both a video call and a visit by staff for land. The rules can also ask for one of them, or only when a reviewer or an open signal asks for it.
- **Not built:** payments that renew by themselves, a picture with feedback.
- **Not done:** the usability test of section 16, the lawyer's review of state rules and legal texts, and any run on a hosted server.

## 14. Main journeys

**Buyer:** search, open a property, compare sellers, sign in, contact one, agree on a visit, share it with someone trusted, say whether it took place, review.

**Owner:** sign in, describe the property, add price, photos and proof, send. When all checks pass it is public. Answer enquiries, say yes or no to brokers, confirm availability, mark it sold or let.

**Broker:** pass identity and registration, find or add the property, name the owner's contact, wait for the yes and the owner's paper, appear beside the other sellers.

**Second seller:** enters the same khasra or unit, sees the property that exists, adds an own offer and proof. A second person who proves ownership freezes the property until a reviewer decides. People who own it together say so with their paper, and the reviewer compares the names.

**Reporter:** press report, choose a reason, get a number and deadline, read the outcome, appeal if affected.

## 15. Design rules

1. Show evidence, not slogans. A badge opens to say what was checked and when.
2. Put price, place and availability first on every property.
3. Ask for one thing at a time, and save as the person types.
4. Never show a number, claim or count that is not real.
5. Work on a phone first. Hindi text gets room to grow and is not cut off.
6. Be calm about risk: say what may be wrong and what to do.

| State of a screen | Behaviour |
| --- | --- |
| Loading | Layout appears at once, with space kept for content |
| Empty | Says why and what to do next |
| Slow | After 3 seconds, says it is still working |
| Offline | Keeps typed text, shows what is not yet sent |
| Error | Plain reason, safe retry, request number for support |
| Not allowed | Says what is needed, without exposing private facts |
| Changed elsewhere | Shows the newer version and keeps the person's text |

## 16. Usability test

Not held yet. Five buyers and five sellers try the site on their own phones, in the language they choose. Tasks: find a flat, list a plot, join an existing property, book a visit and report a fake. A task passes when four of five finish without help.

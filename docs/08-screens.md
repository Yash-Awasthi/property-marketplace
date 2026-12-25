# Screens and flows

What the pages hold and how they behave. The usability test of section 7 has not been held.

## 1. Design principles

1. Show evidence, not slogans. A badge opens to say what was checked and when.
2. Put price, place and availability first on every property.
3. Ask for one thing at a time, and save as the person types.
4. Never show a number, claim or count that is not real.
5. Work on a phone first. Hindi text gets room to grow and is not cut off.
6. Be calm about risk: say what may be wrong and what to do.

## 2. Public screens

| Screen         | Main content                                                                    | Main action             |
| -------------- | ------------------------------------------------------------------------------- | ----------------------- |
| Home           | Buy or rent switch, place search, recent verified properties                    | Search                  |
| Results        | Filters, list and map, one card per property                                    | Open property           |
| Property | Media, price range, place on the map (exact only with the seller's yes), facts, checks, history, sellers of this property | Contact a chosen seller |
| Projects | Units, promised date, builder and RERA number on the card and the property page of the project | Open the project |
| Land           | Boundary, khasra, conversion status, document list, buyer notice                | Contact a chosen seller |
| Seller profile | Role, checks passed, live offers                                                | View offers             |
| Compare        | Up to four properties side by side                                              | Contact a seller        |
| Locality       | Facts, distances and asking price trend with record count                       | Search here             |
| Trust report   | Monthly figures and how they were counted                                       | Read                    |
| Guides         | How to check land, rent safely and spot fraud                                   | Read                    |
| Legal and help | Terms, privacy, ranking, grievance contact, report a problem and follow it by its number | Report |
| Appeal | What was decided about a person or an offer, and a second look at it | Ask for a second look |
| Links from messages | Stop a change of contact, see a planned visit of someone, answer a request as a lawyer or surveyor | Depends on the link |

### Portal pages

| Page          | Main content                                                                              | Main action          |
| ------------- | ----------------------------------------------------------------------------------------- | -------------------- |
| `/`           | Search by intent, type and place, land map, then sections of properties, places and types | Search               |
| `/search`     | Filters, map, property cards with photos, saved search                                    | Open property        |
| `/property/<id>` | Photo gallery, sellers, facts, place, distances, land record | Contact a seller |
| `/in/<kind>-for-<sale or rent>/<place>` | Real listings of one kind in one place, prices, near places. For search engines from five listings on | Open property |
| `/projects`   | New projects, filtered by ready now or being built                                        | Open project         |
| `/commercial` | Shops, offices and buildings for sale and rent, questions to ask before leasing           | Open property        |
| `/prices`     | Asking prices by locality, for sale or rent and by type                                   | Choose a locality    |
| `/tools`      | Loan payment, cost of buying, area converter, asking price estimate                       | Calculate            |
| `/rera`       | What RERA is, official state sites, what to compare, how to complain                      | Open the state site  |

The header menu links to buy, rent, projects, commercial, prices, tools and listing a property.

### Property page order

1. Media, with the first photo loading first. Video, 360 and 3D open on request.
2. Price or price range, sale or rent, area, place and last availability check.
3. What has been checked, and what has not.
4. Facts and total cost estimate.
5. Map with the place that may be shown, and the boundary for land.
6. Sellers of this property: role, checks, price, terms, updated date and contact button.
7. Price and status history.
8. Safety note and report button.

If the property is frozen, a neutral notice replaces the contact buttons.

## 3. Signed-in screens

| Screen                | Main content                                                              |
| --------------------- | ------------------------------------------------------------------------- |
| List a property       | Step form, described below                                                |
| My offers             | Status of each check, availability reminder, views and enquiries, edit    |
| Messages              | Conversation list, chat, call permission, visit booking, block and report |
| Visits                | Upcoming and past, confirmation, share with a trusted person              |
| Saved                 | Properties and searches, alert frequency                                  |
| Requests from brokers | For owners: approve or withdraw broker consent                            |
| Account               | Profile, verification, privacy choices, sessions, data requests           |
| Complaints            | Number, status, deadline, replies                                         |
| Calls | Voice and video in a window over any page, with separate recording agreement |
| Referrals             | Lawyers and surveyors, with any payment to us disclosed                   |
| Plans and invoices    | Price, renewal date, cancel and refund. Hidden while the service is free  |
| Campaigns             | Advert, area, budget, results. Hidden while advertising is off            |

### Listing form

| Step              | Asks for                                                       | Notes                                                      |
| ----------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| 1. What           | Sale or rent, type, role                                       | Later steps change with the type                           |
| 2. Where          | Pin and typed address                                          | A mismatch is shown at once with the distance              |
| 3. Which one      | Khasra, unit or house number                                   | Shows an existing property if found, and offers to join it |
| 4. Details        | Area, facts and total price. For rent: deposit and maintenance | State rules are checked here                               |
| 5. Media | Photos and other media, added once the draft is saved | Uploads continue while the person moves on |
| 6. Proof          | Identity and right to offer                                    | Explains who can see the documents                         |
| 7. Check and send | Full preview                                                   | Lists anything missing with links                          |

## 4. Staff screens

| Screen             | Purpose                                              |
| ------------------ | ---------------------------------------------------- |
| Work lists | Cases in deadline order. One person takes a case at a time |
| Compare properties | Two records side by side, with map, areas and photos |
| Offer review       | Evidence, checks, history and decision with reason   |
| Complaint          | Timeline, legal clock, reply, appeal                 |
| State rules | Every rule as a field, versions side by side, sources, approval by a second administrator |
| Places | Import from a file with a trial run, approval and way back |
| People | Find by exact contact, restrict, ban with two people, roles, passkey resets |
| Audit              | Search by person, item or date                       |
| Legal orders       | Record an order, see the time left, act, keep records |
| Incidents          | Report times, affected people, message, lessons      |
| Security log       | One person's sign-ins and refused steps, with a reason |
| Live video check   | Checklist, result and evidence                       |
| Site visits | Appointment, position and photos taken on the spot |
| Payments | Payments of a person and refunds |

Settings in the account also hold the nominee and any message about an incident.

## 5. Main journeys

**Buyer:** search, open property, compare sellers, sign in, contact one seller, book visit, share visit, attend, close or report.

**Owner:** sign in, enter place and identity, pass checks, go live, answer enquiries, approve or refuse brokers, reconfirm availability, mark sold or let.

**Broker:** pass registration check, find or add property, ask owner for consent, go live beside other sellers.

**Second seller:** enters the same khasra or unit, sees the existing property, adds an offer with own price and evidence.

**Reporter:** press report, choose a reason, get a number and deadline, see the outcome, appeal if affected.

## 6. States every screen must have

| State             | Behaviour                                            |
| ----------------- | ---------------------------------------------------- |
| Loading           | Layout appears at once, with space kept for content  |
| Empty             | Says why and what to do next                         |
| Slow              | After 3 seconds, says it is still working            |
| Offline           | Keeps typed text, shows what is not yet sent         |
| Error             | Plain reason, safe retry, request number for support |
| Not allowed       | Says what is needed, without exposing private facts  |
| Changed elsewhere | Shows the newer version and keeps the person's text  |

## 7. Usability test

Five buyers and five sellers in Raipur try a clickable version on their own phones, in the language they choose. Tasks: find a flat, list a plot, join an existing property, book a visit and report a fake. A task passes when four of five finish without help.

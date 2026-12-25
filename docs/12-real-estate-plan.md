# Real estate plan

Kept as a record of an earlier step. [master-plan.md](../master-plan.md) has the present order of work, and documents 04, 06, 07, 10 and 17 describe the product as it is.

This plan turns the marketplace into a full real estate portal that can stand next to Magicbricks, 99acres, Housing.com, Square Yards, NoBroker, JLL India, CBRE India and the UP RERA portal. It adds to the [product plan](02-product-plan.md) and does not remove anything from it. Research was done on 24 December 2026.

## 1. What the others offer

Square Yards, NoBroker and UP RERA were read directly. Magicbricks, 99acres, Housing.com, JLL and CBRE refuse automated reading, so their rows rest on app store pages, filings, press and search excerpts and should be checked by hand before anyone quotes them.

| Site | What it does well | Where people are let down | Source |
| --- | --- | --- | --- |
| Magicbricks | Price estimate tool, buyer membership, seller packages, many lenders | Paid "deal assured" packages that reviewers say were not delivered | [App page](https://magicbricks.en.aptoide.com/app), [reviews](https://dk.trustpilot.com/review/magicbricks.com) |
| 99acres | Locality and society pages with resident ratings, price trends, registered prices, new launches | Dead and fake listings, ignored refund requests | [Insights](https://www.99acres.com/real-estate-insights-irffid), [app page](https://play.google.com/store/apps/details?id=com.nnacres.app&hl=en) |
| Housing.com | Clean search, filters by amenity and landmark, alerts, chat, valuation and rent calculators | Fraudulent listings and wrong project prices. Its services arm closed in 2025 | [App page](https://apps.apple.com/us/app/housing-buy-rent-sell-pay/id967257660), [press](https://aimgroup.com/2025/11/07/rea-indias-housing-com-to-shut-down-allied-services-vertical-housing-edge/) |
| Square Yards | Projects and developers, rate heatmap, asking against registered prices, valuation, rent documents | Sells its own brokerage, loans and interiors next to the results | [Home page](https://www.squareyards.com/) |
| NoBroker | Direct owner contact, rentals, PG and flatmates, rent agreements, movers | Contact is limited behind plans from ₹1,649 to ₹12,499 before tax | [Home page](https://www.nobroker.in/), [plans](https://www.nobroker.in/commercial/owner/plans) |
| JLL India | Commercial listings by size, list and map, quarterly office reports | Most prices are hidden behind an enquiry | [Market report](https://www.jll.com/en-in/insights/market-dynamics/india-office) |
| CBRE India | Research on office, retail and industrial space | We found no public listing prices | [Insights](https://www.cbre.co.in/insights) |
| UP RERA | Official register of promoters, projects and agents, complaint status, judgments, collection accounts | Search needs a captcha, progress reports are declared by the promoter, and there is no download | [Portal](https://www.up-rera.in/index) |

Complaint codes C1 to C12 in the [user research](01-user-research.md) still decide priorities: fake or dead listings, brokers posing as owners, spam calls, hidden charges and poor support.

## 2. How we answer them

| They have | We build | What we do differently |
| --- | --- | --- |
| Many adverts for one home | One page for each property | All sellers side by side, each with its own proof |
| Photo-led listings | A collage of five photos on the property page and three on each result | The price stays above the photos. Edited media is labelled |
| New launches | A project directory with builder, RERA number, units and ready date | A missing RERA number is shown as missing |
| Price estimates and trends | Price ranges by locality and an estimate for one property | Shown only with 10 or more properties, always with the count, and called asking prices |
| Calculators | Monthly payment, cost of buying, area converter | No loan offers and no lead sold to a lender |
| Commercial listings without a price | A commercial section where the price is required | A checklist of lease terms to ask about |
| A regulator's register | A guide that links to the official sites | We never copy the register or claim to certify it |
| Paid contact | Contact is free | Chat and call without giving a phone number |

We do not copy text, photos, ratings or data from any of these sites.

## 3. Modules

State is "built" when its code, tests and both languages are in the repository.

| Module | Contents | State |
| --- | --- | --- |
| R1 Home | Search first, newest for sale, homes for rent, projects, types, localities, commercial, tools | Built |
| R2 Collage | One to five photos in a mosaic, all-photos grid, chips for video, 360, 3D and plan, swipe strip on phones | Built |
| R3 Result cards | Up to three photos, count, price, price per square foot, sellers, date confirmed | Built |
| R4 Search page | Compact filter bar, removable filters, list beside the map | Built |
| R5 Property page | Price before photos, key facts, in-page links, contact panel | Built |
| R6 Projects | Directory by state of completion, builder link, RERA number | Built |
| R7 Commercial | Shops, offices and buildings to buy or rent, lease checklist | Built |
| R8 Tools | Monthly payment, cost of buying, area converter, asking price estimate | Built |
| R9 Prices | Asking price ranges compared by locality | Built |
| R10 RERA guide | How to check a project, builder or agent on the official site and how to complain | Built |
| R11 Unit types in a project | Each configuration with its size, price and number left | Next |
| R12 Commercial facts | Carpet and built-up area, floor plate, power load, lock-in, yearly increase, fit-out | Next |
| R13 Shared living | PG, hostel and flatmates, with house rules and what the rent covers | Next |
| R14 Locality reviews | Ratings by people whose stay there was checked, with a reply from the subject | Next |
| R15 Price history | Trend by locality once at least four quarters of our own records exist | Needs time |
| R16 Rent papers | Rent receipt and a draft agreement for each state | Needs a lawyer |
| R17 Loans, movers, interiors | A directory of partners with fees shown first | Needs partners |
| R18 Registered prices | Sale prices from the state registry | Needs an official source |

## 4. Rules for honest numbers

1. A price range needs at least 10 different live properties. A home with several sellers counts once. Below that the page says how many there are and gives no range.
2. Every range says that it uses asking prices on this site and is not a valuation.
3. No invented reviews, awards, visitor counts, partners or trends, in any language.
4. Development data is invented and marked as an example. It never uses the name of a real project, builder or person.
5. Advertised positions stay labelled and never change the order of the other results.

## 5. Design

- Search is the first action on the home page and property follows at once.
- Photos carry the page. Colour, borders and decoration stay quiet.
- The price is the strongest text on a card and on a property page.
- Layout space for photos is reserved, so nothing moves while loading.
- Each section of the home page has a layout that fits its content.
- Everything works with a keyboard, at 320 px, in both languages and with reduced motion. Limits are in the [testing plan](10-testing-operations.md).

## 6. Work split

Each package has its own files so that several people can work at once. Shared files, which are the menus, types, texts, styles, server start-up and migrations, belong to the person who joins the work.

| Package | Files |
| --- | --- |
| Collage | `components/gallery.tsx`, `components/viewer.module.css` |
| Cards | `components/property-card.*` |
| Home | `components/home-sections.*`, `app/[lang]/page.*` |
| Search | `app/[lang]/search/*` |
| Property page | `app/[lang]/property/[id]/*` |
| Projects, commercial, RERA | `app/[lang]/projects`, `commercial`, `rera` |
| Tools | `app/[lang]/tools`, `lib/calculators.ts` |
| Server data | `modules/market.ts`, `modules/insights.ts`, `modules/search.ts` |
| Example data | `src/demo.ts` |

## 7. Done means

- Unit, API and browser tests cover the new behaviour, and the full set passes with lint, types and build.
- Every new page has one main heading, passes the accessibility check and does not scroll sideways at 320 px.
- Hidden, closed and merged properties never reach a list, a count or a price range. Frozen ones are labelled in search and are not featured or used for prices.
- The home page stays inside its download limits.

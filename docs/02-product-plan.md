# Product plan: verified property marketplace

Status: draft 3, 24 December 2026. Depends on [01-user-research.md](01-user-research.md). Detailed rules are in [03-requirements.md](03-requirements.md). Complaint (C) and liked (L) numbers refer to that document.

## 1. Product

A marketplace for homes, buildings and land in India. Buyers and sellers are verified, listings show evidence, and people talk through in-app chat and calls without giving away their phone numbers.

Decided scope:

- Starts in Raipur, built to expand across India. Each state opens once its legal rule set is reviewed.
- Sale and rent, for homes, buildings, commercial space, plots and farmland.
- Owners, brokers and builders can all list, clearly labelled.
- Every listing must have coordinates, a typed address and a price.
- Each real property exists once. Several sellers of the same property appear together in a "Sellers of this property" section.
- Photos, video, 360 views, 3D models and hosted tours are all accepted.
- Free for now. The platform fee and advertising campaigns are fully built, but stay switched off until you decide to charge and the lawyer agrees.
- Website only.

Working assumptions:

- Hindi and English from the start, because the launch city is Raipur.
- The platform does not hold deposits, tokens, rent or sale money.

Outside the agreed scope: mobile apps, home loans, interiors, packers and movers, auctions, token or rent payments, AI search. The site shows the range of asking prices for an area, with the number of records behind it. It gives no value for a single property.

The [real estate plan](12-real-estate-plan.md) adds to this scope. Feature numbers below are unchanged.

## 2. Roles

| Role                      | Can do                              | Must prove                                                    |
| ------------------------- | ----------------------------------- | ------------------------------------------------------------- |
| Visitor                   | Search and view listings            | Nothing                                                       |
| Buyer | Save, chat, request a call or visit | Phone or email. A confirmed phone before a call, and an identity check if the seller asks for one |
| Owner                     | List own property                   | Identity and evidence of ownership                            |
| Authorised representative | List for an owner                   | Identity and the owner's confirmation, or a power of attorney |
| Broker                    | List with the owner's consent       | Identity and RERA agent registration where required           |
| Builder                   | List projects                       | Business details and RERA project registration where required |
| Reviewer                  | Check documents and listings        | Staff account with two-factor sign-in                         |
| Support                   | Handle tickets and refunds          | Staff account with two-factor sign-in                         |
| Administrator             | Manage settings and roles           | Staff account with two-factor sign-in                         |

## 3. Features

All 54 features are part of the finished product. The phase shows only the order of building, because some features depend on others. Public launch happens after phase 3.

Not built: 3D scans (B15) and masked calls (F8), which wait for a tested viewer and a licensed provider. Done by staff until a supplier is chosen: identity checks (A2), registration checks (A4) and land records (D6). Built and switched off: fees and adverts (G1, G9). Everything else is in the code. [Section 17 of the architecture](04-architecture.md) has the details.

### Accounts and verification

| ID  | Feature                                                           | Answers     | Phase |
| --- | ----------------------------------------------------------------- | ----------- | ----- |
| A1  | Phone sign-in with one-time code, and email as backup             | Base        | 1     |
| A2  | Identity check through a provider, with an alternative to Aadhaar | C6, C7      | 1     |
| A3  | Ownership evidence review: deed, tax receipt, state land record   | C4, C6      | 1     |
| A4  | Broker and builder registration check against the state RERA site | C6          | 1     |
| A5  | Dated badge stating what was checked, how, and when it expires    | C4, L3, L10 | 1     |
| A6  | Consent record, data download, correction and account deletion    | Law         | 1     |
| A7  | Live video identity check for vacant land and remote sellers      | C7          | 2     |

### Listings

| ID  | Feature                                                                                                               | Answers   | Phase |
| --- | --------------------------------------------------------------------------------------------------------------------- | --------- | ----- |
| B1  | Sale and rent forms for home, building, commercial unit, plot, farmland and new project                               | Land gap  | 1     |
| B12 | Coordinates, typed address and price are compulsory, and the pin is compared with the address                         | C4, C9    | 1     |
| B13 | One page per property, with a section listing all its approved sellers                                                | C4, C12   | 1     |
| B14 | Rent details: deposit, maintenance, notice period, available date and total move-in cost                              | Requested | 1     |
| B2  | Photos, floor plan and documents, with location data removed from public copies                                       | L3        | 1     |
| B3  | Duplicate prevention by land or unit identity, location, area and photos. A second seller joins the existing property | C4        | 1     |
| B4  | Availability reconfirmation. The listing is hidden if the seller does not answer                                      | C4        | 1     |
| B5  | Lister type shown from verified evidence                                                                              | C6        | 1     |
| B6  | Price and status history on every listing                                                                             | C11, L8   | 1     |
| B7  | Report button and correction request with a tracked outcome                                                           | C8, C9    | 1     |
| B8  | Full cost: price, charges, estimated stamp duty and brokerage                                                         | Requested | 1     |
| B11 | A project cannot be published without a RERA registration number, or a reviewed reason why none is needed             | Law       | 1     |
| B9  | On-site visit by staff with dated, geotagged photos                                                                   | C4, L10   | 2     |
| B10 | Video, 360 photo and video, 3D models and links to hosted tours                                                       | L3        | 1     |
| B15 | 3D scans shown in the browser (Gaussian splats)                                                                       | L3        | 3     |

### Land

| ID  | Feature                                                                                      | Answers     | Phase |
| --- | -------------------------------------------------------------------------------------------- | ----------- | ----- |
| D1  | Survey number, extent, boundary drawn on the map, road access, zoning and conversion status  | Land gap    | 1     |
| D2  | Document checklist by state, showing provided, missing and reviewed                          | Land gap    | 1     |
| D3  | Notice on who may buy farmland, by state and residency                                       | Land gap    | 1     |
| D4  | Hold for review if two properties overlap or many small plots are cut from one survey number | Double sale | 1     |
| D5  | Referral to an independent lawyer or surveyor                                                | Land gap    | 2     |
| D6  | Land record lookup through a commercial provider                                             | Land gap    | 2     |
| D7  | State rule sets for land, rent, fees and RERA, changeable without a software release         | Law         | 1     |

### Search

| ID  | Feature                                                          | Answers        | Phase |
| --- | ---------------------------------------------------------------- | -------------- | ----- |
| E1  | Filters that never return an excluded result                     | C10, L2        | 1     |
| E2  | Map with draw-an-area, and position kept on return               | C10, L6        | 1     |
| E3  | Saved searches, favourites and alerts with a frequency control   | L7             | 1     |
| E4  | Paid placement labelled, and main ranking factors published      | Law            | 1     |
| E5  | Distance from metro, school or workplace                         | C11, requested | 2     |
| E6  | Side-by-side comparison                                          | Requested      | 2     |
| E7  | Locality price trends, shown only where there are enough records | L8             | 3     |

### Chat, calls and visits

| ID  | Feature                                                                               | Answers  | Phase |
| --- | ------------------------------------------------------------------------------------- | -------- | ----- |
| F1  | Chat tied to a listing, with photo and document sharing                               | L4       | 1     |
| F2  | Voice call in the browser, agreed or scheduled in chat. Phone numbers are never shown | C5       | 1     |
| F3  | Contact consent: the buyer approves each person who may call, and can withdraw it     | C5, C12  | 1     |
| F4  | Block, report, quiet hours and message limits                                         | C5       | 1     |
| F5  | Warnings on risky messages: payment requests, QR codes, one-time codes, links         | C7       | 1     |
| F6  | Visit booking with reminders, confirmation and no-show record                         | L4       | 1     |
| F7  | Video call for remote viewing                                                         | L4       | 2     |
| F8  | Masked calls to ordinary phones through a licensed provider                           | C5       | 2     |
| F9  | Call recording, only with notice and agreement from both sides                        | Disputes | 3     |

### Payments, support and trust

| ID  | Feature                                                                            | Answers    | Phase |
| --- | ---------------------------------------------------------------------------------- | ---------- | ----- |
| G1  | Platform fee through a licensed payment company                                    | Revenue    | 3     |
| G9  | Advertising campaigns, always labelled, with RERA details checked before they run  | Revenue    | 2     |
| G2  | Refund rule beside the price, and automatic refund when a stated promise is missed | C1, C2, C3 | 3     |
| G3  | Cancel in the same number of steps as buying                                       | Law, C3    | 3     |
| G4  | Support tickets with number, owner and deadline visible to the user                | C1         | 1     |
| G5  | Reviews only after a confirmed visit or deal, with a right of reply                | L5         | 2     |
| G6  | Fraud queue: linked accounts, repeated photos, odd prices, mass messaging          | C7         | 1     |
| G7  | Staff audit log                                                                    | Law        | 1     |
| G8  | Public trust report: fake listing rate, response time, refund time                 | C1, C8     | 3     |

## 4. Rules the product must keep

1. Never call a property "clear title" or "100% verified". State the specific check.
2. Never ask for, or allow a request for, payment before a visit.
3. Never pass an enquiry to anyone the buyer did not choose.
4. Safety features stay free. Payment never buys a verification badge or a higher place in the sellers section.
5. Staff may not promise a refund that the published terms do not contain.
6. Offer no preference or filter by religion, caste or region.

## 5. Compliance

This is a planning list, not legal advice. A property and technology lawyer must confirm it before design sign-off.

| Area                               | What it means for the product                                                                                                                                                                                                                                                                                                                                          | Date or status                                | Confidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RERA Act 2016                      | The definition of agent, section 2(zm), includes a person who "introduces, through any medium, prospective buyers and sellers". Its core wording concerns paid work in real estate projects. Registration as an agent may be needed, state by state                                                                                                                    | In force                                      | Read in the Act                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| RERA, Chhattisgarh                 | No rule aimed at portals was found, which does not prove there is none. The regulator is active: it fined a Raipur developer ₹8 lakh in October 2026 for unregistered plot sales. Ask about agent registration before launch                                                                                                                                           | In force                                      | [The Statesman](https://www.thestatesman.com/india/cgrera-fines-mahaganpati-developers-rs-8-lakh-for-selling-plots-without-rera-registration-1503648366.html/amp), search summary                                                                                                                                                                                                                                                                                                                                   |
| Chhattisgarh Rent Control Act 2011 | Written notarised agreement, deposit up to three months' rent, police notice within 7 days, limits on yearly increases                                                                                                                                                                                                                                                 | In force in district headquarters towns       | Read in a [copy of the Act](https://vidhijudicial.com/the-chhattisgarh-rent-control-act,2011-250416174745.html)                                                                                                                                                                                                                                                                                                                                                                                                     |
| Chhattisgarh land rules            | Agricultural plots under 5 decimals cannot be registered. Tribal land has strict limits on sale                                                                                                                                                                                                                                                                        | In force                                      | News and guides. See requirements, section 7                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| RERA portals, Karnataka            | A circular dated 13 December 2019 told digital portals active in the state to register within two months, avoid advertising unregistered projects and keep records. Portals unwilling to do so must limit themselves to advertising and carry a disclaimer. Chat, calls and visit booking probably go beyond advertising, so plan to register before opening Karnataka | Whether it is still in force is not confirmed | Two secondary sources agree: [Zeus Law](https://zeus.firm.in/wp-content/uploads/Newsletter-January-2020.pdf) and [RERA Filing](https://rerafiling.com/rera-article-detail.php/656/guidelines-for-releasing-of-advertisement-in-print-and-electronic-media). Official text not read. Housing ministry guidance also reportedly treats portals engaged in selling plots or apartments as agents ([Propnewz](https://www.propnewz.com/blog/property-portal-broker-rera-agent-registration-bengaluru-buyer-2026-10-20)) |
| RERA portals, Maharashtra          | MahaRERA ordered facilitating portals to register in October 2019. The appellate tribunal set this aside on 6 January 2023 and sent it back. No fresh decision was found                                                                                                                                                                                               | Open                                          | Law firm summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| RERA listings                      | Registered agents must not facilitate sales in unregistered projects that need registration. Penalty: ₹10,000 a day, up to 5% of the cost of the property sold. Builders may not take more than 10% before a registered agreement                                                                                                                                      | In force                                      | Read in the Act                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| RERA advertising                   | Maharashtra requires registration number, website and QR code in advertisements. Other states differ                                                                                                                                                                                                                                                                   | In force                                      | Secondary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| E-Commerce Rules 2020 as amended   | Acknowledge complaints in 48 hours and resolve in one month. Publish ranking factors in order. Label sponsored listings. Show the lowest 30-day price beside a reduction. Join the National Consumer Helpline process. Audit yearly for dark patterns and display a certificate                                                                                        | Amendment starts 1 January 2027               | Rule text reproduced by [TaxGuru](https://taxguru.in/corporate-law/consumer-protection-commerce-amendment-rules-2026.html)                                                                                                                                                                                                                                                                                                                                                                                          |
| Do those rules cover us?           | Property is not "goods", but listings and plans are services. Not settled. Plan to comply                                                                                                                                                                                                                                                                              | Open                                          | Our reading                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| DPDP Act and Rules 2025            | Separate itemised notice, consent and withdrawal, breach notice to users promptly and details to the Board in 72 hours, one-year logs, grievances resolved within 90 days, parental consent for children                                                                                                                                                               | Main duties 13 May 2027                       | Several law firms agree                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| CERT-In Directions 2022            | Report listed cyber incidents within 6 hours of noticing them. Keep system logs for 180 days                                                                                                                                                                                                                                                                           | In force                                      | Secondary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| IT Rules 2021 as amended           | Named grievance officer. General complaints in 7 days, some removal requests in 36 hours, intimate or impersonation content in 2 hours, court or government orders in 3 hours. AI-altered media must be labelled                                                                                                                                                       | Since 20 February 2026                        | [MediaNama](https://www.medianama.com/2026/02/223-meity-amendments-it-rules-synthetic-media-deepfakes/)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Aadhaar                            | Offline e-KYC or app credentials need registration with UIDAI. QR or copy checks reportedly do not. Always offer another method. Do not store Aadhaar numbers                                                                                                                                                                                                          | In force                                      | [Ikigai Law](https://www.ikigailaw.com/article/658/aadhaar-authentication-and-offline-verification-amendment-rules). Storage rule is our policy                                                                                                                                                                                                                                                                                                                                                                     |
| Money laundering law               | Real estate agents with turnover of ₹20 lakh or more have reporting and record duties. May apply if we count as an agent                                                                                                                                                                                                                                               | In force                                      | Secondary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Payments                           | Holding buyers' money for sellers probably needs a payment aggregator licence. Use a licensed company                                                                                                                                                                                                                                                                  | RBI directions, September 2025                | Our inference                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Calls and messages                 | Promotional calls need registered numbers and recorded consent. In-app voice between users: no express exemption or bar found                                                                                                                                                                                                                                          | Changing                                      | Secondary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Farmland, all states               | State limits on buyers. Non-residents generally cannot purchase                                                                                                                                                                                                                                                                                                        | In force                                      | Sources conflict by state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Accessibility                      | Aim for WCAG 2.2 AA                                                                                                                                                                                                                                                                                                                                                    | Our standard                                  | Not researched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

The strictest complaint clock wins: acknowledge within 48 hours, resolve within 7 days, and run separate urgent queues for the 36, 3 and 2 hour cases.

Questions for the lawyer:

1. Is the Karnataka portal circular of 13 December 2019 still in force, and must we register as a RERA agent there and in other states? Start with Chhattisgarh. Does being free now, or charging a platform fee later, change the answer?
2. Do the E-Commerce Rules apply to a listing platform?
3. Does the money laundering law apply to us at launch?
4. What wording can a verification badge safely use?
5. Does in-app calling, or masking through a provider, need any authorisation?
6. In Chhattisgarh, who may buy farmland, how must tribal land be handled, and does the 5 decimal rule apply to undiverted land inside city limits?

## 6. Modules

One application with strict internal boundaries, not separate services. Each module owns its data, and others use it only through its interface. This allows parallel work without the cost of running many services.

| Module                   | Owns                                                                   | Features                         | Needs                 |
| ------------------------ | ---------------------------------------------------------------------- | -------------------------------- | --------------------- |
| M0 Foundation            | Repository, build pipeline, environments, design system, shared types  | All                              | None                  |
| M1 Identity              | Accounts, sessions, roles, consent                                     | A1, A6                           | M0                    |
| M2 Verification          | Identity, ownership and registration checks, badges                    | A2 to A5, A7                     | M1, M3 interface      |
| M3 Property and offers   | Properties, sellers' offers, duplicate matching, history, availability | B1, B3 to B6, B8, B9, B11 to B14 | M1                    |
| M11 Media                | Upload, checks, conversion, viewers                                    | B2, B10, B15                     | M0                    |
| M4 Land and state rules  | Boundaries, survey data, state rule sets                               | D1 to D7                         | M3 interface          |
| M5 Search                | Index, filters, map, alerts                                            | E1 to E7                         | M3 interface          |
| M6 Conversations         | Chat, calls, visits, contact consent                                   | F1 to F9                         | M1, M3 interface      |
| M7 Trust and support     | Reports, fraud queue, tickets, reviews                                 | B7, G4 to G6, G8                 | M1, M3 and M6 events  |
| M8 Billing and campaigns | Fees, adverts, invoices, refunds                                       | G1 to G3, G9                     | M1, M3                |
| M9 Staff console         | Review queues, audit log view, settings                                | G7                               | M2, M3, M7 interfaces |
| M10 Notifications        | Email, SMS, push, preferences                                          | Shared                           | M1                    |

### Parallel order

| Wave | Runs at the same time                                     | Starts when                                |
| ---- | --------------------------------------------------------- | ------------------------------------------ |
| 0    | M0, plus agreed interfaces and test data for every module | Plan approved                              |
| 1    | M1, M3, M4, M10, M11                                      | Wave 0 done                                |
| 2    | M2, M5, M6                                                | M1 and M3 interfaces are stable            |
| 3    | M7, M8, M9                                                | Wave 2 events are available                |
| 4    | Phase 2 and 3 features in every module                    | Phase 1 journeys pass from end to end      |
| 5    | Full security, load, failover and accessibility testing   | All 54 features done and hosting available |

Rules for parallel work: one owner per module, no two people changing the same module at once, interface changes agreed before coding, and every merge passes the full test suite.

### Technology

See [04-architecture.md](04-architecture.md) for the technology, data storage, failure handling, security and legal controls.

## 7. Delivery stages

| Stage                 | Output                                                            | Move on when                                                              |
| --------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1. Research           | Research document, interviews                                     | Main assumptions confirmed by interviews                                  |
| 2. Requirements       | User stories with acceptance tests, compliance list               | You approve scope, and the lawyer answers questions 1 to 4 and 6          |
| 3. Design             | Screens, data model, interfaces, threat model, privacy assessment | Clickable prototype tested with 5 buyers and 5 sellers                    |
| 4. Build              | Modules by wave                                                   | Tests, lint, type check and build pass for each module                    |
| 5. Verify             | End-to-end, security, load, accessibility and restore tests       | No open critical or high issues                                           |
| 6. Pilot              | Raipur, invited users                                             | Targets in section 8 are met                                              |
| 7. Launch and operate | Monitoring, support rota, incident plan                           | Reviewed monthly                                                          |
| 8. Expand             | Rest of Chhattisgarh, then one state at a time                    | That state's rule set is reviewed and the previous area meets its targets |

Stage 1 desk research is done, but interviews are not. Stage 2 has started: scope is decided, and the first requirements and the technical architecture are drafted.

## 8. Targets

Starting proposals, to be adjusted after the pilot.

| Measure                                          | Target                     |
| ------------------------------------------------ | -------------------------- |
| Listings confirmed available in the last 14 days | 95%                        |
| Reported listings decided within 24 hours        | 90%                        |
| Confirmed fake listings among live listings      | Under 0.5%                 |
| Duplicate properties among live properties       | Under 0.5%                 |
| Unwanted contact reports per 100 enquiries       | Under 1                    |
| First human reply to a support ticket            | Under 4 working hours      |
| Refunds sent within 5 working days of approval   | 100%                       |
| Search results, 95th percentile                  | Under 500 ms at the server |

## 9. Main risks

| Risk                                                   | Response                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Too few listings at launch                             | Raipur first, and recruit owners and brokers by hand first                                     |
| Verification is slow or costly                         | Start with manual review, measure cost per listing, then automate                              |
| Sellers dislike strict checks                          | Show progress, save drafts, and give verified listings a visible badge                         |
| Forged documents pass review                           | State the limits of each check, use independent lawyers for title, keep evidence               |
| Users move to WhatsApp                                 | Make in-app calls and visits more convenient, and warn about payment fraud                     |
| Regulator treats the platform as an unregistered agent | Register before launch, or launch without chat, calls and visits in that state                 |
| Media costs grow while the service is free             | Limit file sizes, measure cost per listing, and set a monthly spending cap                     |
| False claims attach to a real property                 | Hide each offer until authority is checked, and freeze the property when ownership is disputed |
| Illegal plotting is listed                             | Require RERA details and review many small plots from one survey number                        |
| Regulation changes                                     | Keep state rules and deadlines as settings, and review quarterly                               |

## 10. Decisions

Decided on 24 December 2026:

1. Market: Raipur first, then all of India.
2. Scope: sale and rent, with all 54 features in the finished product.
3. Who may list: owners, brokers and builders, with one page per property.
4. Revenue: free now. Fee and advertising are built and switched off.
5. Platform: website only.
6. Architecture: full enterprise setup, able to move between providers.

Later decision: a fee tied to a completed deal strengthens the case that the platform acts as an agent under RERA. Labelled advertising carries less of that risk. Take legal advice before choosing.

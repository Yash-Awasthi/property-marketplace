# Requirements: property, offers, location, media and rent

The rules that the product keeps. Accounts, search, chat, trust and staff are in [05-platform-requirements.md](05-platform-requirements.md).

Numbers marked (start) are first guesses to tune during the pilot. They are settings, not fixed in code.

## 1. Main idea

A **property** is the real place. It exists once. An **offer** is one seller's proposal to sell or rent it. A property page shows the place once, with a "Sellers of this property" section listing every approved offer.

| Record         | Holds                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Property       | Type, coordinates, typed address, area, land or unit identifiers, boundary, shared media, history           |
| Offer          | Property, seller, sale or rent, price, charges, terms, availability, seller's own media, authority evidence |
| Authority      | Why this seller may offer it: owner, representative, broker with consent, or builder                        |
| Match decision | Which properties were compared, the result, who decided and why                                             |

A property may have sale and rent offers together. One seller may have at most one live sale offer and one live rent offer on the same property.

What makes the site different from the large portals: one page for each real property with all its sellers, an owner who controls who may sell, an enquiry that goes to one chosen seller, phone numbers that are never shown, and paid places that are labelled.

### Decisions

Made by the owner in December 2026.

| Subject | Decision |
| --- | --- |
| Where | Raipur first, then Chhattisgarh, then India, with the same features everywhere |
| Income | A monthly fee for each listing, sponsored places and local adverts. No commission |
| Start of the fee | When the client turns it on. Free until then |
| First price | ₹199 a month for the first listing, down to ₹100 from the 51st, ₹100 more when sponsored, plus GST |
| Contacts | Those of sellers and buyers are never shown. A local advertiser chooses what a click opens, also a phone number |
| Exact place | Every listing shows it. Flat numbers stay private |
| Brokers | Allowed with the owner's consent. They state what they ask of the buyer. An owner's listing has no brokerage |
| Enquiries | Owners are helped by staff when they ask or do not answer. Brokers handle their own |
| Approval | By hand for each broker and advert, and for each listing until the seller is verified |
| Verified seller | Three confirmed deals. The mark goes when a report is upheld |
| Land | A live video call. A visit only when a reviewer asks for one, because it is costly |
| PG | May say that it is for women or for men. An operator with a lease that allows a PG may offer it |
| Local adverts | Not accepted: anyone who offers property or finds buyers, lawyers, loans, alcohol, tobacco, gambling and medicine. The free list of lawyers and surveyors cannot be bought |
| Map | Our own, from OpenStreetMap with the official border. Mappls is the second choice and Google the third, because they cost money |
| Payment company | Razorpay |
| Chat | Fixed rules, and a language model for chat only |
| Administrators | Yash first, Swastik second |
| Never | One enquiry sold to many brokers, repeated sales calls, anything copied from other portals |

## 2. Required to publish

No listing goes live without all of these:

1. Sale or rent, and property type.
2. Coordinates, set by a map pin or the device's location.
3. Typed address: house, plot or survey number, street or locality, village or ward, city, district, state and PIN code.
4. Price as a number. "Price on request" is not accepted. Rent needs monthly rent, deposit and maintenance.
5. Area with its unit, converted to square feet and square metres.
6. Lister role and evidence of authority.
7. At least one real photo of the property (start: one for land, three for buildings).
8. RERA registration number for a project, or a reviewed reason why none is needed.
9. Land only: khasra or survey number, village, tehsil and land use.

## 3. Location

| ID      | Requirement                                                           | Acceptance test                                                                                                            |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| R-LOC-1 | Pin and typed address are both mandatory                              | Given either is missing, when the seller publishes, then publishing is refused and the missing field is named              |
| R-LOC-2 | The pin must lie in India and inside the selected state and district  | Given a pin in one state and an address in another, then publishing is refused with the reason                                 |
| R-LOC-3 | Pin and typed address are compared                                    | Given they differ by more than 1 km (start), then the seller must correct one or send it for review                        |
| R-LOC-4 | A pin on a published property cannot be moved silently                | Given the seller moves it, then the change goes to review, the old pin stays visible and the change is recorded in history |
| R-LOC-5 | Remote owners can place the pin by map                                | Given location permission is refused, then map placement still works                                                       |
| R-LOC-6 | "Location confirmed on site" needs a visit or live capture at the pin | Given only a map pin, then this label is not shown                                                                         |
| R-LOC-7 | The exact pin is public only with the seller's yes, and an offer needs this yes before it can be sent. Flat and door numbers never are | Given no yes, then the offer cannot be sent, and one from before this rule shows the middle of the locality. The unit number is hidden until a visit is confirmed |
| R-LOC-8 | Land shows a boundary as well as a pin                                | Given a plot, then the seller draws or uploads a boundary and its area is compared with the stated area                    |

Device location can be faked, so on-site capture is supporting evidence, not proof.

## 4. No duplicates

### Identity keys

| Type                    | Exact match when all are equal                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| Land                    | State, district, tehsil, village, khasra number and, where one exists, plot number. ULPIN alone also matches |
| Flat or office unit     | Project or building, tower, floor and unit number                                                            |
| House or whole building | Municipal property number, or ward, street and house number                                                  |
| Project                 | State and RERA registration number                                                                           |

Likely match: same type, within 50 m for buildings or 200 m for land (start), and area within 10% (start). Overlapping land boundaries and reused photos also count. Price is never used to rule out a match, because sellers quote different prices.

| ID      | Requirement                                                | Acceptance test                                                                                                                                  |
| ------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| R-DUP-1 | Exact match joins the existing property                    | Given khasra 48/1 in a village is live, when another seller enters it, then they are shown the existing property and can only add an offer to it |
| R-DUP-2 | Likely match asks, then reviews                            | Given a likely match, when the seller says "different property", then the listing waits for a reviewer and is not public                         |
| R-DUP-3 | Two flats at the same coordinates are not duplicates       | Given units 301 and 302 in one tower, then both publish                                                                                          |
| R-DUP-4 | Two people submitting at once cannot create two properties | Given simultaneous submissions of the same key, then one property and two offers exist                                                           |
| R-DUP-5 | Part of a khasra is allowed only with a boundary           | Given two parts that overlap, then the second goes to review                                                                                     |
| R-DUP-6 | Reviewers can merge and separate                           | Given a merge, then chats, saves, visits and old links continue to work, and the action can be reversed                                          |
| R-DUP-7 | The same seller cannot repeat an offer                     | Given a live sale offer, when the same seller adds another, then they are sent to edit the first                                                 |
| R-DUP-8 | Spelling does not defeat matching                          | Given "Shankar Nagar" and "Shankarnagar" or the Hindi spelling, then they are treated as the same locality                                       |

No system can promise zero duplicates, because false addresses and unrecorded units exist. The target is under 0.5% of live properties (start), measured by monthly sampling.

### Sellers of this property

| ID      | Requirement                                                                                    | Acceptance test                                                                                                                                |
| ------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| R-SEL-1 | Show each approved seller's role, checks passed, price, terms, date updated and contact button | Given three approved offers, then all three appear on one page                                                                                 |
| R-SEL-2 | An offer stays hidden until authority is checked                                               | Given a broker without the owner's yes or signed letter, then the offer is not public                                                                    |
| R-SEL-3 | A verified owner can see and withdraw consent for any broker offer                             | Given consent is withdrawn, then that offer is hidden at once and the broker is told                                                           |
| R-SEL-4 | Order is the proven owner, then checks passed, then latest confirmation of availability. Payment never changes it | Given a paying seller, then their position here is unchanged. The order rule is published                                                      |
| R-SEL-5 | The buyer chooses whom to contact                                                              | Given one enquiry, then only the chosen seller receives it                                                                                     |
| R-SEL-6 | Search shows the property once, with lowest and highest price and number of sellers            | Given three offers, then one search result appears                                                                                             |
| R-SEL-7 | Competing ownership claims freeze the property                                                 | Given two people claim sole ownership, then new contact is paused, both are asked for evidence and a reviewer decides whether it returns       |
| R-SEL-8 | Selling closes everything                                                                      | Given the owner marks it sold, then all sale offers close and saved buyers are told. Given a broker marks it sold, then the broker's own offer closes and the owner is asked. Without an answer in 7 days the others stay open |

R-SEL-7 matters: reported cases include land sold in a dead owner's name and the same land resold within two weeks.

## 5. Media

All media types are welcome. Only location, price and the other items in section 2 are compulsory.

| Type                   | Accepted                                                           | How it is shown                                                    |
| ---------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Photos                 | JPEG, PNG, WebP, HEIC                                              | Gallery with zoom                                                  |
| Video, including drone | MP4, MOV, WebM                                                     | Streamed at several qualities                                      |
| 360 photo              | Equirectangular JPEG                                               | Panorama, linked room to room                                      |
| 360 video              | MP4                                                                | Panorama player                                                    |
| 3D model               | GLB, glTF                                                          | Rotate and zoom in the browser                                     |
| 3D scan                | Gaussian splat files                                               | Opened on request, with photos shown on devices that cannot run it |
| Floor plan             | Image, PDF, 3D model                                               | Gallery and viewer                                                 |
| Hosted tours           | Links from an approved list, such as Matterport, Kuula and YouTube | Embedded                                                           |

| ID      | Requirement                                                          | Acceptance test                                                                                             |
| ------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| R-MED-1 | Uploads resume after a dropped connection | Given a 300 MB video stops halfway, then it continues from there |
| R-MED-2 | Every file is checked for type, size and malware before it is public | Given a renamed program file, then it is rejected                                                           |
| R-MED-3 | Embedded location data is removed from public copies                 | Given a photo with GPS data, then the public copy has none. The original value is kept privately for checks |
| R-MED-4 | Edited, staged or generated media must be declared and labelled      | Given a virtually furnished room, then the label is visible on the image                                    |
| R-MED-5 | Phone numbers and links inside images are detected                   | Given a number on a photo, then the picture is refused                                            |
| R-MED-6 | Photos copied from another property are flagged                      | Given a match, then the listing goes to review                                                              |
| R-MED-7 | Heavy media never blocks the page                                    | Given a slow mobile connection, then price, address and first photo appear before any tour loads            |
| R-MED-8 | Every tour has a plain alternative                                   | Given a browser without 3D support, then photos are shown instead                                           |
| R-MED-9 | Media belongs to the seller who uploaded it                          | Given that seller leaves, then their media goes and other offers remain                                     |

Starting limits per offer: 50 photos of 25 MB, 5 videos of 300 MB, 30 panoramas of 50 MB, 3 models of 200 MB. Storage and streaming are likely to be the largest running cost while the service is free, so usage is measured from day one.

Not allowed: illegal or sexual content, identifiable people without permission, identity documents, and media the seller has no right to use.

## 6. Rent

| ID      | Requirement                                                                                              | Acceptance test                                                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| R-RNT-1 | Show monthly rent, deposit, maintenance, brokerage, notice period, available date and total move-in cost | Given a rent offer, then the total is shown before contact                                                                        |
| R-RNT-2 | State rules apply to the deposit                                                                         | Given a rented home in a city, when the deposit exceeds three months' rent, then publishing is refused with the legal reason |
| R-RNT-3 | No preference or filter by religion, caste or region                                                     | Given such text in a listing, then it goes to review. No such filter exists                                                       |
| R-RNT-4 | A reminder of duties is given to both sides                                                              | Given a tenancy, then written notarised agreement and police notice within 7 days are listed                               |
| R-RNT-5 | No payment before a visit                                                                                | Given a message asking for a token or gate pass fee, then a warning appears and it can be reported in one step                    |
| R-RNT-6 | A let property leaves search                                                                             | Given it is marked let, then the offer closes and can be reopened later with a new date                                           |

A state's rent control Act can exempt some premises, such as government-owned accommodation, and outside notified areas an older Act can apply. R-RNT-2 must read these conditions from the state rules.

## 7. State rules

Each state has a rule set with a source, a checked date and a person responsible. A state opens for listings only after its set is reviewed. Properties in other states can be saved as drafts.

| Rule set part    | Starting value, first state                                                                                                                                                                                                                                                                                               | Status                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Land identifiers | District, tehsil, village, khasra. Records on the state's site: B-1, P-II, map                                                                                                                                                                                                                                                     | Secondary sources                                                                         |
| Small farm plots | Under 5 decimals (about 2,178 sq ft) of agricultural land cannot be registered. Diverted urban plots are reportedly exempt                                                                                                                                                                                                | News reports. Check the Act                                                               |
| Tribal land      | Land held by a tribal owner cannot go to a non-tribal buyer in scheduled areas. Elsewhere it needs prior written permission from an officer of Collector rank or above. In scheduled areas the bar also covers municipal and diverted land, so plots and houses must be checked, not only farmland. Always sent to review | High Court judgment, [Paramjit Singh Suri, 2022](https://indiankanoon.org/doc/101396586/) |
| Farmland buyers  | Guides disagree on whether non-farmers need permission                                                                                                                                                                                                                                                                    | Lawyer to confirm                                                                         |
| Plotted projects | RERA number required above the legal threshold. The regulator fines sellers of unregistered plots                                                                                                                                                                                                              | News reports                                                                              |
| Rent             | Deposit up to three months. Yearly increase up to 10%, or 5% where rent is ₹2,000 or less                                                                                                                                                                                                                                 | Read in a copy of the Act                                                                 |
| Stamp duty       | 5%, or 4% for women and joint owners                                                                                                                                                                                                                                                                                      | Secondary sources. Show as an estimate                                                    |
| Registration fee | 4%. The cabinet approved half the fee for women. Start date, and whether it covers buildings, not confirmed                                                           | News reports. Show as an estimate                                                         |

| ID      | Requirement                                          | Acceptance test                                                                                             |
| ------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| R-STA-1 | A closed state cannot publish                        | Given Kerala has no reviewed rule set, then a listing there stays a draft and the seller can ask to be told |
| R-STA-2 | Rules can change without a software release          | Given a new deposit limit with a start date, then it applies from that date                                 |
| R-STA-3 | A small farm plot is stopped                         | Given 1,500 sq ft of undiverted farmland in the first state, then publishing is refused with the reason        |
| R-STA-5 | Tribal ownership is asked for every type of property | Given the seller answers yes or does not know, then the listing goes to review before it is public          |
| R-STA-4 | Illegal plotting signs go to review                  | Given many small plots cut from one khasra, or side by side from one seller, then they are held for review |
| R-STA-6 | A sale answers four questions about ownership        | Given an owner has died, a case is open or the seller does not know, then the listing goes to review first |

## 8. Offer states

Draft, Checking, Live, Paused, Sold or Let, Expired, Removed.

- Checking to Live needs identity, authority, location and duplicate checks.
- Live to Paused happens if availability is not reconfirmed within 14 days (start).
- Paused to Expired happens after 30 more days (start).
- Removed is set by staff, with a reason the seller can see and appeal.

## 9. Website only

There are no mobile apps, so these limits must be designed for:

- Calls inside a browser ring reliably only while the site is open. Calls are therefore agreed in chat or scheduled, and a missed call sends a message.
- Notifications use SMS, email and browser push. Browser push on iPhone needs the site added to the home screen.
- The site must work well on a mid-range phone and a slow connection, in Hindi and English.

# Product

What the marketplace does, who uses it, and the rules it keeps. The pages themselves are in [screens.md](screens.md). Numbers come from `apps/server/src/settings.ts`.

## The idea

A **property** is the real place. It exists once. An **offer** is one seller's proposal to sell or rent it. A property page shows the place once, with every approved seller on it.

```mermaid
flowchart LR
  O[Owner] -->|offer| P((One property page))
  B1[Broker with the owner's yes] -->|offer| P
  B2[Builder] -->|offer| P
  P --> V[Buyer chooses one seller]
  V --> C[Chat, call, visit]
  C --> D[Deal, confirmed by both]
```

| What makes it different | How |
| --- | --- |
| No repeated listings | The same khasra, flat or house joins the page that exists |
| The owner is in control | A broker appears only with the owner's yes, and the owner can take it back at once |
| One enquiry reaches one seller | It is never sold on to others |
| Phone numbers stay private | Chat and calls run on the site |
| Honest order | Payment never changes the order of results. Paid places are labelled |

## Roles

There is one kind of account. A person is a buyer or a seller by what they do, so one account can own a home, sell another as a broker and look for a third.

| Role | How a person gets it | What it is for |
| --- | --- | --- |
| Visitor | Opens the site | Search, read, compare, report |
| Signed in | A one-time code and a name, 18 or over | Chat, calls, visits, saving, alerts |
| Owner, representative, broker, builder | Chosen for each listing | Offers property |
| Office owner, manager, member | Opens an office or accepts an invitation | Shares listings, chats and figures of a firm |
| Program of an office | A key made by the office | Listings in, enquiries out: [partner interface](../engineering/partner-interface.md) |
| Lawyer or surveyor | Added by an administrator | Answers requests by a link, without an account |
| Support, reviewer, administrator | Two administrators agree | Staff work |

### Visitors, buyers and sellers

| Action | Visitor | Signed in | Seller, for own offers |
| --- | --- | --- | --- |
| Search, map, prices, tools, guides | Yes | Yes | Yes |
| Compare up to four properties | On this device | Kept in the account | Yes |
| Report something | With a number and a code | Also a message, with files | Yes |
| Save properties and searches, get alerts | No | Yes | Yes |
| Contact one chosen seller | No | 10 new chats on the first day, then 50 a day | Not about an own offer |
| Call in the browser | No | With a confirmed mobile number, when both allow it | With a passed identity check |
| Propose, accept and share a visit | No | Yes | Yes |
| Review a seller | No | Once for each completed visit | Can reply once |
| List a property | First step, then sign-in | Yes | Yes |
| Appeal a decision | With the code of a report | Once for each decision | Yes |

### Offices

An office has up to 100 people, and a person is in one at a time. What a person lists as a broker or builder belongs to the office. What they list as an owner or representative stays their own.

| Action | Owner | Manager | Member |
| --- | --- | --- | --- |
| Listings, chats, figures of the office | Always | Always | With the right given |
| Invite and remove members, set their rights | Yes | Yes | No |
| Make managers, rename the office, set up team sign-in | Yes | No | No |
| Hand a listing and its chats to a colleague | Any | Any | Own |
| Keys for programs | Yes | Yes | No |

### Staff

Every staff session needs a passkey. Nobody decides about their own account, a property they sell or a report about them.

| Action | Support | Reviewer | Administrator |
| --- | --- | --- | --- |
| Find a person, with a recorded reason | Yes | Yes | Yes |
| Read reports and answer | Yes | Yes | Yes |
| Correct personal data | Yes | No | Yes |
| Decide reports, appeals and checks | No | Yes | Yes |
| Open a private paper or a reported chat, for a named case and 30 minutes | No | Yes | Yes |
| Restrict a person, carry out legal orders | No | Yes | Yes |
| Places, state rules, fees, switches, roles, money, incidents, logs | No | No | Yes |

These need two different people:

| Action | Asks | Approves |
| --- | --- | --- |
| Joining or separating properties | Reviewer | Another reviewer |
| Ban, or its end | Reviewer | Administrator |
| Staff roles, passkey reset, opening a state, a file of places | Administrator | Another administrator |
| Ending a removal by legal order | Reviewer | Administrator |
| Keeping a restriction, an appeal, a risky identity check | First reviewer | A different reviewer |

An administrator counts as a reviewer here, and two active administrators always stay.

### States of an account

| State | How it comes | What still works |
| --- | --- | --- |
| Active | At sign-up | Everything of its roles |
| Restricted | A reviewer, or three upheld reports about payment messages. Looked at again within 48 hours | Reading, open chats and visits, closing own offers, appeal. Public offers pause |
| Leaving | The person asked to delete it. Signing in within 7 days stops it | Reading and privacy choices. Offers are hidden at once |
| Banned | Two people | The appeal and the own data |

## Listing a property

Nothing goes public without all of these:

1. Sale or rent, and the type: plot, farmland, project, house, flat, whole building, shop or office, PG or hostel.
2. A pin on the map, and the typed address with PIN code. The pin must lie in India and near the chosen locality.
3. A price as a number. Rent also needs deposit and maintenance. "Price on request" is not accepted.
4. The area with its unit.
5. Real photos: one for land, three for a building.
6. Proof of the person and of the right to offer.
7. For land its khasra, village, tehsil and use. For a project its RERA number, or a reviewed reason why none is needed.
8. The seller's yes to show the exact place. Flat and door numbers stay private until a visit is confirmed.

### Proof by kind of seller

Every seller needs a passed identity check.

| Seller | Proof of the person or firm | Proof for the property |
| --- | --- | --- |
| Owner | Identity | Registered deed, B-1 or municipal tax receipt |
| Representative | Identity | Power of attorney with its last day, and the ownership paper |
| Broker | RERA agent registration | The owner's yes and the owner's own paper. For an owner without phone or email: a signed letter, for six months at most |
| Builder | Business registration | The RERA certificate for a project, the ownership paper otherwise |

A yes to a broker covers one offer, a range of prices and six months. The owner answers under Broker requests, within 30 days. A price outside the range waits for the owner. The broker cannot open the owner's paper.

An owner who lists nothing can claim the property with the same proofs. A proven owner sees everybody else who offers it:

| Who offers it | What the owner can do |
| --- | --- |
| Broker | Take the offer down at once |
| Representative | Hide it at once. A reviewer then checks that the power of attorney has ended |
| Builder | Object. It stays until a reviewer has read the contract |
| Another owner | Nothing here. Two proofs that do not fit together freeze the property |

### One page for each property

| Type | Same property when all of these are equal |
| --- | --- |
| Land | State, district, tehsil, village, khasra and plot number. ULPIN alone also counts |
| Flat or office unit | Building or project, tower, floor and unit |
| House or building | Municipal number, or ward, street and house number |
| Project | State and RERA number |

An exact match joins the existing page. A likely match asks the seller, and a reviewer decides when the seller says it is another place. Likely means the same type, within 50 m for buildings or 200 m for land, and an area within 10%. Overlapping boundaries and reused photos also count. A different price never rules out a match. Reviewers can join and separate properties, and old links keep working.

### Life of an offer

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> checking: sent by the seller
  checking --> live: every check passed
  live --> checking: a check no longer holds
  live --> paused: not confirmed, or by staff
  paused --> live: confirmed again
  paused --> expired: 30 days later
  live --> closed: sold, let or withdrawn
  closed --> draft: opened again
  live --> removed: by staff, with one appeal
```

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

- **What changes later.** A changed price starts no check, but one more than 20% from the approved price is looked at. A new description or picture of a public listing waits for a reviewer while the approved one stays. A new place or size hides the listing until it is approved again.
- **Availability** is asked 12 days after the last confirmation. Without an answer the offer is hidden on day 14, and ends 30 days later.
- **Photos made on the spot** are needed for a seller's first three listings, all land and flagged listings. The page offers only the camera, and takes three photos and a video of 20 seconds with position and time. Within 250 m of the pin it passes.
- **Verified seller.** Three confirmed deals with different buyers, one of them proven by a deed or agreement, and no upheld report about a false listing. New listings then skip the approval, except land and flagged ones. An upheld report takes the mark.
- **Sold or let.** When a proven owner marks it sold, all sale offers close. When a broker does, only the broker's own closes and the owner is asked. A seller can name the buyer, who is asked once.

## Chats, calls and visits

```mermaid
sequenceDiagram
  actor Buyer
  participant Site
  actor Seller
  Buyer->>Site: Message to one chosen seller
  Site->>Site: Look for contacts and outside deals
  alt Nothing found
    Site->>Seller: Delivered
  else Found
    Site-->>Buyer: Not delivered, with the reason
  end
  Buyer->>Seller: Suggest a time
  Seller->>Buyer: Accept
  Note over Buyer,Seller: The flat number is shown now
  Buyer->>Site: We met
  Seller->>Site: We met
  Site-->>Buyer: May write a review
```

- A chat belongs to one buyer and one offer. It closes when the offer has ended and nobody has written for 90 days.
- A message with a phone number, email, link or an invitation to deal elsewhere is not delivered, also in Hindi words or split over several messages. The sender reads why and can ask a reviewer.
- Fees before a visit, one-time codes and QR payments carry a warning.
- Calls need the permission of both sides and respect quiet hours. Recording needs both, and lies only on the device of the person who made it.
- Both sides say whether a visit took place. Different answers go to a reviewer.
- Blocking stops chats, calls and visits at once.

## Rent and state rules

- A rent offer shows rent, deposit, maintenance, brokerage, notice period and the whole sum to move in, before contact.
- No listing may state a wish about religion, caste, region, food or family, and no such filter exists.
- Each state has its own rules with a source and a start date: deposit limit, small farm plots, tribal land, stamp duty. A state opens for listings only when two administrators agree. Until then its listings stay drafts.
- Tribal ownership is asked for every type of property. "Yes" and "I do not know" go to a reviewer.
- A sale also asks whether all owners agree, whether one has died, and whether there is a loan or a dispute.

## Reports and appeals

Anyone can report a listing, message, photo or person, and gets a number and a deadline.

| Kind | Deadline |
| --- | --- |
| Intimate content, impersonation, accounts of children | 2 hours |
| Illegal content | 36 hours |
| Everything else | Answered within 48 hours, decided within 7 days |

Each decision can be appealed once, and another reviewer hears it. Many reports alone never remove a listing.

## Money

Listing is free until an administrator sets the first day of the fee. The first listing is then ₹199 a month, falling to ₹100 from the 51st, with ₹100 more for a sponsored place, plus GST. Buyers never pay. Local businesses can advertise after approval. Offers of property, lawyers, loans, alcohol, tobacco, gambling and medicine are refused as adverts.

## Limits

| Subject | Limit |
| --- | --- |
| Media of one offer | 50 photos, 10 floor plans, 30 panoramas, 5 videos, 5 360 videos, 3 models, 3 scans, 5 tours |
| Size of one file | Photo and plan 25 MB, panorama 50 MB, video 300 MB, model 200 MB, scan 100 MB, paper 20 MB |
| Storage of one account | 3 GB, or 10 GB after an identity check, and 1 GB a day |
| Upload of many listings | 500 rows in a file, 50 listings a day, 500 once earlier ones passed |
| Messages | 30 a minute, files up to 20 MB |
| Validity of checks | Identity 24 months. Business, video call and visit 12 months. Registrations until their own end |
| Session | 30 days |

# Product plan: requirements and design

Status: approved 30 December 2026. Nothing here is built unless it says so. Where this plan differs from [03](03-requirements.md), [05](05-platform-requirements.md) or the [ranking policy](legal/listing-ranking-policy.md), this plan wins, and those documents change together with the code. What the site does today, for each role and page, is in [08](08-screens.md).

Numbers marked (start) are first guesses. They are settings, not fixed in code.

## 1. What we are building

A property website for Raipur first, then Chhattisgarh, then India, with the same features everywhere. Owners list directly, and on an owner's listing the buyer pays no brokerage. Brokers may list, but only with the owner's consent, and must state what they ask of the buyer. The site earns from monthly listing fees, sponsored places and local adverts. It takes no commission.

What makes it different from the large portals:

1. One page for each real property, with all its sellers on it.
2. The owner controls who may sell the property.
3. An enquiry goes to one chosen seller and is never sold on.
4. Phone numbers of sellers and buyers are never shown.
5. Paid places are labelled, and paid days on which we did not show the listing are given back (section 7).

## 2. Decisions

| Subject | Decision |
| --- | --- |
| Income | Listing fee for each month, sponsored places, local adverts. No commission |
| Fees start | When the client turns the switch on. Listings are free until then |
| First price | ₹199 a month for each listing, ₹299 when sponsored, both plus GST |
| Contacts | Those of sellers and buyers are never shared. Chat, browser calls and visits stay on the site. Local advertisers choose what a click opens, also a phone number |
| Exact place | Every listing shows it, as today. Flat numbers stay private |
| Enquiries | Owners are helped by staff when they ask or do not answer. Brokers handle their own |
| Approval | By hand for each broker and advert, and for each listing until the seller is verified |
| Brokers | Allowed, never needed |
| Plots | Video and automatic checks first. A personal visit only when something is flagged |
| Phases | They change the places and the load, not the features |

## 3. Sellers of one property

Built today: one property holds many offers, exact duplicates join it, doubtful ones go to staff, and an owner can take back consent.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-SEL-1 | A side list shows every approved seller with name, role and own price | Given an owner and two brokers, then one page shows three prices |
| P-SEL-2 | The proven owner comes first and is marked | Given a broker who listed earlier, then the owner is still above |
| P-SEL-3 | All offers stay open until the property is sold or let | Given a buyer who chats with one broker, then the other sellers stay visible |
| P-SEL-4 | A broker's offer needs the owner's yes before it is public | Given no yes, then the offer stays hidden |
| P-SEL-5 | The proven owner can take down any broker's offer at once | Given the owner withdraws, then the offer is hidden and the broker is told |
| P-SEL-6 | When the only proven owner marks it sold, every sale offer closes | Given three offers, then all three close |
| P-SEL-7 | Silence never closes the offer of another seller | Given a broker who marks it sold and an owner who does not answer for 7 days, then only the broker's offer is closed and each other seller is asked whether the property is still available |
| P-SEL-8 | A sale ends every proof of the old owner | Given a sold property, then the old title and every consent built on it no longer count, and a new listing for sale needs a new paper |
| P-SEL-9 | Owners who hold a property together are not treated as a dispute | Given a couple named on one deed, then both are marked as owners and the property is not frozen |
| P-SEL-10 | A consent covers one broker, sale or rent, a price range and six months (start) | Given a broker who sets a price outside the range, then the old price stays until the owner agrees |
| P-SEL-11 | Brokerage is stated before contact | Given a broker's offer, then the side list shows what the buyer pays, or "none". An owner's offer cannot ask for any |
| P-SEL-12 | Control over a property is free | Given fees are on, then claiming a property, answering a broker and taking an offer down cost nothing |

**Three gaps in the code today.** They must be closed before launch:

1. A title that passed once keeps counting after a sale. The former owner could open the listing again, agree to a broker or take others down (P-SEL-8).
2. When a broker reports a sale and the owner does not answer in 7 days, the offers of all sellers close. One broker could remove the others this way (P-SEL-7). A broker whose report the owner denies gets a mark, and the third one goes to a reviewer (start).
3. Two people who prove ownership always freeze the property, also a married couple (P-SEL-9).

**Claim.** An owner who never listed can also claim the property, by the same proof of identity and title. The owner then has every right of this section without an own offer. Today these rights need an own listing.

**After a sale.** If a sale did not happen, the seller can say so within 30 days (start), and a person decides whether the old title counts again. Letting a home ends nothing: the owner can list it again next year with the same title.

**Several owners.** A joint owner says so when claiming. A reviewer compares the names on the paper. Any joint owner can withdraw a consent. When one marks it sold, the others are asked, and until they answer the property shows no new contact. Heirs show the paper that names them, such as a mutation record. Two claims that do not fit together still freeze the property.

**What the owner can take down.** Brokers at once, whichever joint owner agreed to them. A representative's offer is hidden at once, and a reviewer confirms that the power of attorney has ended. A builder's offer goes to a reviewer, because a contract may bind the owner.

**Consent of an owner without an account.** The broker enters the owner's phone number. The owner gets a link, signs in with a code, sees the broker's name, the property, the price range and the brokerage, and says yes or no. The number is not shown to anyone else. A yes from a phone does not prove ownership, so the title is still checked, and the name on it must fit the person who said yes. An owner without a phone signs a paper, which a reviewer checks.

## 4. Approval

Today a listing goes live by itself when its checks pass. A last check named `approval` is added.

- The administrator sees the automatic results, photos, map, papers and earlier decisions on one page, then approves or refuses with a reason. The decision on the ownership paper is made on the same page, so one listing is opened once and not twice.
- A price change of up to 20% from the approved price (start) needs no new approval. A larger one is flagged, because a very low price is the usual bait.
- A new place, area or owner hides the listing until it is approved again. A new photo or text waits alone, and what was approved stays visible.
- The seller sees that the listing waits, and the expected time.
- Lists can be sorted by date, price, expiry, city and risk.

**Two people from the first day.** The code lets nobody open a state, bring in places, give a staff role or ban a person alone. Nobody decides about an own listing either. The client and one more trusted person are both made administrators before launch. With one person nothing can be published in Chhattisgarh.

Approval by hand is the limit on growth. Each decision is timed, so that the client can see how many staff the next phase needs.

### Verified sellers

A seller earns the badge "Verified seller" with three confirmed deals and no upheld report. New listings of a verified seller go live when their checks pass, without waiting for the approval. The badge does not replace the paper of ownership: a person looks at that once for each property, also for a verified seller.

- A person still looks at plots, at anything flagged, and at one in twenty of the others after they are live (start).
- A changed owner, a doubtful duplicate and a question about ownership always wait for a person.
- The badge opens to say what it means: "3 deals confirmed on this site". It does not promise that a listing is free of problems.
- One upheld case of a false listing takes the badge away, and all live listings of that seller are looked at again.
- The badge belongs to a person, not to an office. A listing of an office skips the wait only when the person who lists has it. It is not handed over with a listing.
- At least one of the three deals is proven by a deed or agreement (start), because three small rentals among friends are easy to invent. A PG bed does not count.
- After a changed phone number or email, new listings wait for a person for 14 days (start). A stolen account with a badge would otherwise publish at once.
- An owner with one home will rarely earn it. That is fine: owners list once, and a person approves it once.

### How we know that a property is sold or let

We cannot know for certain: the deal happens outside the site and there is no open register to ask. So there are two levels, and they are never mixed.

| Level | How it is reached | What it does |
| --- | --- | --- |
| Reported | The seller marks it sold or let. For a broker, the owner is asked too, as today | Closes the listing. Does not count for the badge |
| Confirmed | The buyer or tenant says yes on the site, or a reviewer has seen the registered deed or rent agreement | Counts for the badge, the figures and the right to review |

**The seller is responsible.** The owner or the broker marks the property sold or let with one tap. Until then the monthly fee goes on, so there is a reason to do it. The payment page and every reminder say so.

- The listing leaves the site at once and the next debit is stopped. After the first 48 hours (section 7) days already paid are not refunded, but the place can be used for another listing until they end.
- When the owner marks it, all sale or rent offers of the property close. When a broker marks it, the broker's own offer closes at once, and the owner is asked. The others close only on the owner's yes (P-SEL-7).
- For the public the listing is gone. Its record is kept for invoices, complaints, price history and the badge, as long as the rules on keeping data allow.
- While listings are free there is no fee to push the seller, so the question about availability does that work: no answer in time hides the listing.

**Finding out when nobody says it.**

1. When closing, the seller chooses what happened: sold or let through this site, sold elsewhere, or no longer for sale. For the first, the seller picks the buyer from the chats of that listing, and the buyer gets one question: "Did you take this property?"
2. Fourteen days after a visit (start) both sides are asked once whether a deal was made.
3. The question about availability every 14 days, a listing that is not renewed, and a report "already sold" each lead to the question.
4. If the seller says it is available and the buyer says it was bought, the listing is paused and a person looks.

**Against false deals.** The three buyers must be different people with a checked phone, not linked to the seller or to each other, and each needs a chat and a confirmed visit on the site. Deals that a deed or agreement proves need no chat. Names of others, identity numbers and the price can be covered on the paper. It is deleted after the decision, and only the result is kept.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-DEAL-1 | Only confirmed deals count | Given three listings marked sold without an answer from buyers, then there is no badge |
| P-DEAL-2 | One buyer counts once for a seller | Given one account that confirms three deals, then one counts |
| P-DEAL-3 | No answer changes nothing | Given a buyer who does not answer, then the deal stays reported |

### Brokers and RERA

A broker needs an approved identity and the owner's consent. A RERA number is required for property in a registered project. For other resale it is optional and shown as a badge. The code asks every broker for it today, so this becomes a rule of each state that names the kinds of property. Sources disagree on resale. Until the lawyer has answered, the present strict rule stays.

## 5. Checking that a property is real

In this order. A flag sends the listing to a person and never refuses it alone.

Today all land in Chhattisgarh needs both a live video call and a visit by staff. The rules of a state can ask for one, the other or both, but not for "only when flagged". That fourth choice is added, and until then no plot can go live without a visit.

1. **Facts.** The drawn boundary against the stated area, the pin against the chosen place, duplicates, and the khasra number against the official record, looked up by a reviewer.
2. **Capture on the spot.** The seller opens a link on a phone at the property. The page takes photos and a short video with position and time, and shows a code that the seller says aloud. Photos from a GPS camera app are accepted as extra evidence, because the position inside a photo can be edited.
3. **Review.** The reviewer sees the photos, the video, the pin, the drawn boundary and where each capture was made on one page.
4. **When flagged.** A broker must visit and capture again. An owner confirms in a notice: "This is my property and it looks like this. I accept a ban if it is false." The answer is kept. Staff visit only when this does not settle it.

Not everyone does step 2, or it would stop honest sellers as the site grows:

| Seller and listing | What is asked |
| --- | --- |
| First listing of a seller, any plot, or a flagged listing | Capture on the spot, about two minutes |
| Seller with three approved listings and no upheld report (start) | Ordinary photos. One listing in twenty is asked for a capture (start) |
| Owner who lives elsewhere | A link that someone at the property can open, without an account. It works once and for 24 hours (start) |

An upheld false photo puts the seller back in the first row.

Comparison with satellite pictures was considered and dropped: old and missing data would flag too many honest sellers.

## 6. Chat

Built today: buyer and seller chat, calls in the browser, visits, blocking, and detection of phone numbers, links and payment tricks in English and Hindi. A number in a chat only gives a warning today.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-CHT-1 | A message with a phone number, email, link or social account is not delivered | Given a number written in Hindi words, then it is held |
| P-CHT-2 | A message that offers an unlisted property or asks to leave the site is not delivered | Given "I have another plot, not on this site", then it is held |
| P-CHT-3 | The sender is told that it was not delivered, and why | Given a held message, then the sender sees the reason and can edit it |
| P-CHT-4 | The sender can ask for a review | Given a wrong decision, then a reviewer can release the message |
| P-CHT-5 | Repeated evasion restricts the account | Given three confirmed cases (start), then a reviewer decides on a restriction |
| P-CHT-6 | People know that messages are checked | Given a first chat, then a notice says so before anything is sent |
| P-CHT-7 | A number split over several messages is found | Given "98765" and then "43210", then the second is held |
| P-CHT-8 | Files are read before they are delivered | Given a photo of a visiting card or a QR code, then it is held |
| P-CHT-9 | Honest numbers pass | Given a price, an area, a khasra number, a PIN code or a time, then the message is delivered |
| P-CHT-10 | Names and other free text follow the same rules | Given a phone number in the name of a person, office or file, in a visit note or in a review, then it is refused |

**Design.** The present rules run first, at no cost. What they do not settle goes to a small language model, which answers allow, hold or unsure. Names and account details are not sent. Unsure is delivered and marked for sampling. A link to a page of this site is always allowed, and a flat number is given through the visit, as today. Files that a program cannot read are refused, with a request for a photo or PDF. If the model is not available, the rules alone decide, so chat never stops. The text of a message can itself hold personal data, and the model may run outside India. The supplier's place of processing and time of keeping are checked before launch, and the privacy text names them. Until then the rules work alone.

**Cost.** At the reported price of Claude Haiku 5.5, $0.10 per million tokens in and $0.50 out, a check of about 500 tokens in and 50 out costs about $0.000075, or $75 for a million messages.

**Limits.** Calls are not listened to, so numbers can be said there, and people who meet at a visit can exchange them. No software prevents that. For a listed property this costs us nothing, because the income is the listing fee. The rule that matters is the one against unlisted property.

The checks must be tested on real Hindi, English and mixed messages before launch: at least 500 labelled examples (start), with the share of wrong holds reported.

## 7. Listing fees

Built today: plans, invoices, tax and refunds for an account. They do not control any listing, and no payment company is connected.

- An administrator keeps a price table by city, type, sale or rent, and price band. A city can be free while another pays, so that a new city can fill first. It starts with ₹199 a month plus GST for one listing and the lower prices for many below. The full price with tax is shown before payment.
- The client's switch turns fees on, with a date at least 30 days ahead, because the terms promise that notice. Everyone gets the notice at once, and until the date nothing is charged, so no listing disappears at once. When the switch is turned off again, debits stop and paid periods run to their end. Nobody is charged without agreeing to it first.
- A paid period is 30 days. The listing shows its last day to the seller and to staff.
- Payment is by UPI AutoPay or by hand. Recurring payments reportedly need [notice 24 hours before each debit](https://paymentsecuritypros.com/rbi-e-mandate-framework-2026/) and allow up to ₹15,000 without a PIN.
- The seller is reminded 10, 3 and 1 days before the end. Staff see the same listings as a call list, sorted by expiry.
- After a failed payment the listing stays for 3 days (start), then it is hidden, not deleted. Paying brings it back. When it is paid within those days, the new period starts at the end of the old one, so the days are never free.
- Within 48 hours of a debit the seller can take the listing down for a full refund. The place then ends too. This works once for one property and seller, or a listing could stay free for ever.
- The first paid period starts when the listing goes live, not when it is paid. If it is refused, the whole fee goes back.
- Each seller pays for the own offer. An owner and a broker on one property are two listings. An owner who only controls the property pays nothing.
- A hidden listing is never debited. A seller who did not confirm availability gets no new debit, but the days already paid run on.
- Automatic payment is agreed up to a highest sum that the seller sees. When more places would go above it, the seller agrees again, because the bank would refuse the debit.
- Days on which the listing was hidden through no fault of the seller are added to the period. This covers a fault of the site, a check that ended well, and a freeze by a claim that was refused. A sponsored listing also gets back the extra price for those days. Money left in an advert budget is paid back when the advertiser stops.
- GST is added only once the business is registered for it. Services reportedly need registration [above ₹20 lakh of turnover a year](https://razorpay.com/learn/gst-registration-limits/). An accountant confirms this and the rate.
- Cancelling takes no more steps than buying.
- Monthly payment does not replace the question whether the property is still available. That question also stays free of charge.

Razorpay and Cashfree both fit. The choice follows written quotes, because published fees disagree.

### Price for many listings

Each listing has a price by its place in the count, so one more listing never makes the total lower. No listing costs less than ₹100.

| Listings of one seller | Price of each, a month |
| --- | --- |
| The first | ₹199 |
| 2nd to 5th | ₹125 |
| 6th to 20th | ₹115 |
| 21st to 50th | ₹110 |
| From the 51st | ₹100 |

| Count | Total a month, before GST | Average |
| --- | --- | --- |
| 1 | ₹199 | ₹199 |
| 5 | ₹699 | ₹140 |
| 10 | ₹1,274 | ₹127 |
| 20 | ₹2,424 | ₹121 |
| 50 | ₹5,724 | ₹114 |
| 100 | ₹10,724 | ₹107 |

- The seller pays for places, not for fixed listings. When a flat is sold, another takes its place without a new charge, after approval. Apart from sold and let, a place changes its listing at most twice in a period (start), or one place would serve many listings in turn.
- All places of a seller renew on one day. A place added in between costs the share of the days that are left.
- The count is by seller or office, in any society. The price table can change it for each city.
- Sponsored costs ₹100 more for each listing and has no discount.
- For many homes in one society the seller enters the society once and uploads a table of the units, with a test run as today. One proof can cover them all if it names them all. Every unit still needs its own number, price and at least one own photo, and a reviewer approves the group on one page.
- The lowest prices never buy a higher place in the results.

## 8. Sponsored places

- A sponsored listing costs ₹299 a month plus GST (start), about 50% more than an ordinary one.
- A sponsored listing must match every filter of the search, and its property must lie in the searched place or within the chosen distance.
- At most three on a result page, taking turns when more have paid.
- They carry the label "Sponsored". "Suggested" is only for places that nobody paid for.
- The order of all other results does not change.
- A sponsored property is not repeated among the ordinary results of the same page.
- The card shows the seller who paid, with that seller's price and role. The property page keeps its order, with the owner first. A broker is told this before paying.
- Two sellers who sponsor one property take turns in one place.
- Only an approved listing without an open flag can be sponsored. While it is flagged or hidden, the days do not count.
- The seller sees before paying how many others share the places in that area. When each would show on fewer than one in five searches (start), no more are sold there.

**"Suggested" by the client.** An administrator can pick live listings by hand. They use the same three top places, after the paid ones, so there are never more than three. Each pick has a reason that is recorded, and ends after 30 days (start). It is never sold, in money or otherwise: a listing for which anything was given is "Sponsored".

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-SPO-1 | Filters also hold for paid places | Given a search for 3 bedrooms, then no sponsored flat with 2 appears |
| P-SPO-2 | At most three, always labelled | Given two that paid and two suggested, then both paid ones and one suggested are on top, each with its label |
| P-SPO-3 | Payment changes nothing else | Given the same search with and without sponsored listings, then the ordinary order is the same |

**Texts that change with this.** The site says today that nobody can pay to be higher. The property page, the box with similar properties, the page about plans, the ranking policy, the terms and R-SEL-4 are rewritten in the same change, in both languages. The present adverts for a property, billed by view and switched off, are replaced by sponsored places. Two ways to pay for the same thing would confuse.

## 9. Local adverts

A separate part of the site with its own role. Today only a live property can be advertised.

**Advertiser.** Registers a business, a category such as painter, interiors, movers or shop, and what it offers. An administrator approves the business and every picture or video, also after a change. A linked website is looked at again every month (start), because it can change after approval.

**Not accepted.** Anyone who offers property or finds buyers: they list and pay as sellers. Also lawyers, whose professional rules restrict advertising (the lawyer confirms this), loans without proof of a licence, alcohol, tobacco, gambling and medicine. The free list of lawyers and surveyors stays as it is and cannot be bought.

**What a click does.** The advertiser chooses: open a website, open the place in Google Maps, call or write to a phone number, or open the page of the business on this site. The choice is approved with the advert, and changing it needs a new approval. Every one of these counts as a click. This is only for local advertisers. Owners, brokers and builders never show a number or an outside link, because the listing fee depends on it.

**Where it shows.** The advertiser picks cities, areas learned from listings, or a point on the map with a slider for the radius. When several areas are chosen, the slider starts at the median of their sizes. The map shows the covered area and the expected views for a week.

**Billing.** By view, by click, or both, from a budget paid in advance, with a daily limit. A view counts after one second on screen. One person counts once a day for a view and once for a click. Robots, the advertiser's own visits and many clicks from one network do not count, and an advertiser can ask for a review of a day. The present code for property adverts already does this for views.

**Buyer's side.** Adverts sit beside results and on property and locality pages, always labelled. They are the only banners, except for one that can be closed on the home page. No pop-ups elsewhere.

## 10. Places and distance search

### Today

Exact distance in PostgreSQL, which met its speed targets with a million properties on one laptop. The weak part is the data: 25 places typed by hand for Raipur district, each a centre and a radius. Some Hindi and English spellings do not meet: गुढ़ियारी and Gudhiyari, पचपेड़ी नाका and Pachpedi Naka, भाटागांव and Bhatagaon.

### Places

1. Import states, districts, tehsils, villages and wards with codes from the [Local Government Directory](https://www.data.gov.in/catalog/local-government-directory-lgd). The import with a trial run, approval and way back exists.
2. Colonies, societies, sectors and local names are not kept as a list. No complete one exists for India. They are learned from listings, as described below.
3. Use a boundary where one is available, and otherwise a centre and radius. The pin suggests the city, town or village and the seller confirms it.
4. Correct the sound rules: ड़ and ढ़ must meet both "r" and "d", and गांव must meet "gaon" and "gao". Each place has aliases, and searches that find nothing are listed for staff.

Open map boundaries are under the ODbL, which asks for attribution and can require sharing of a derived database. Keep that data in its own tables.

### The buyer's city comes first

The same name exists in many cities. Today "Shankar Nagar" finds the one in Raipur and the one in Bhilai together. Every search therefore belongs to one city.

The city is, in this order: the one named in the search, the one the buyer chose before, the one at the position the buyer allowed, or the one the buyer picks from a list on the first search. It is always shown beside the box and can be changed there.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-CTY-1 | A name is looked for in the buyer's city first | Given the city Raipur and "Shankar Nagar", then only the one in Raipur is used |
| P-CTY-2 | A city in the sentence wins for that search | Given the city Raipur and "Shankar Nagar Bhilai", then Bhilai is searched and the page says so |
| P-CTY-3 | A name that is only elsewhere is offered, not guessed | Given a name found only in Bilaspur and Durg, then both are shown with their city and the buyer picks |
| P-CTY-4 | Two areas with one name in one city are told apart | Given listings of two colonies named Ashok Nagar that lie 6 km apart, then both are offered, each with a nearby known area |
| P-CTY-5 | Suggestions always show what a place lies in | Given any suggestion, then it reads "Shankar Nagar, Raipur" |

When the box is not enough, the buyer narrows the place in one of three ways:

1. **List.** State, district, then city, town or village. It ends there, because only these exist as an official list for all of India.
2. **Pin and radius.** A pin on the map with a slider.
3. **Address.** As much as is known: colony, society, sector, scheme of a development authority or the housing board, street, landmark or PIN code. It is matched with the addresses of listings in that city.

#### Areas are learned from listings

The seller picks the city, sets the pin and types the colony, society or sector freely, with suggestions from what others in that city typed. From this the server builds the areas:

- Names with the same sound in the same city and near each other become one area, so "Shankar Nagar", "Shankarnagar" and "शंकर नगर" are one. The same name far away is another area.
- An area is suggested to buyers from three listings by different sellers (start). A listing with a rarer name is still found by typing that name.
- Its centre and size come from the pins. One wrong pin does not move it, because the middle value is used.
- Staff only join or separate names that the rules got wrong. They do not type lists.
- When a name has no listing in the city, the page says so and offers the map with a radius, not listings from another city.

This works the same in every city, and the detail grows with the listings. The areas seeded for Raipur today remain as a start.

**What depends on a locality today.** Every property must lie in one locality of a fixed list. From now on it lies in an official town or village, which is compulsory, and in a learned area once one exists.

| Part | How it goes on |
| --- | --- |
| Listing form | Asks for city or village, pin and free text. A pin outside the town and its surroundings goes to a person |
| Check of pin and place | Against the town or village, and against the learned area when it has one. A name that is far from its other listings is flagged, so that nobody borrows the name of a better area |
| Same property, small plots from one khasra | Compared within the village and by distance, not by the typed area |
| Pages of a locality and `/in/` pages | Kept with their addresses. A learned area gets one when five listings are live, as today |
| Prices and trends | By learned area from 30 records on, otherwise by town |
| Reviews of localities, saved searches, alerts, places of adverts | Stay with their place. When two areas are joined, they move to the joined one, and the old address leads there |
| Rules by district, such as deposits | From the official town or village |

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-ARE-1 | No page or saved search is lost | Given the 25 places of today with saved searches, reviews and pages, then all work after the change |
| P-ARE-2 | Joining areas loses nothing | Given two joined areas with an alert each, then both people are still told |

**Around a city.** People who search in Raipur also mean Birgaon and Nava Raipur, which are places of their own. Each city has a list of surrounding places. They are included, shown as a filter "with surroundings", and one tap removes them. Staff set the list when a city opens.

### Order of matching and the note below the box

1. What was chosen comes first: city, type, price, bedrooms and every other filter. Nothing outside it is shown.
2. The typed words are then matched one by one with the addresses and names of the listings that are left. Listings with all the words come first. If none has all, those with most of them follow under a heading that says so.

A small note stands directly below the search box after a search with a place name: "Showing listings whose address mentions Shankar Nagar. Some nearby homes may not. **Search by distance instead**".

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-NTE-1 | The switch to distance is only offered, never made by itself | Given a search by name, then results stay the same until the buyer taps |
| P-NTE-2 | A tap finds the typed place on the map, with a pin and a slider | Given "Shankar Nagar" in Raipur, then the pin stands there and the radius starts at 3 km (start) |
| P-NTE-3 | The buyer can move the pin | Given a wrong pin, then moving it searches again |
| P-NTE-4 | Every other filter stays | Given 2 bedrooms under ₹15,000, then both still hold |
| P-NTE-5 | One tap goes back to the search by name | Given a search by distance, then the note offers the way back |

The centre of the search is found in this order, inside the chosen city. Only the last step can cost money:

1. The area learned from our own listings, with the middle of their pins.
2. The buyer's position, if they choose "Near me".
3. A lookup at Google, only for a name that our listings do not know.

The slider works without a map, so the search by distance also works without a Google key. Then step 3 is left out and the centre of the city is used. The map opens only when the buyer wants to see or move the pin.

**Map supplier: Google Maps**, for the map and for finding a place. The code knows only Mappls today, so an adapter is needed. The Google terms do not allow its results on another supplier's map, and they limit how long a found position may be kept. So the found position serves that one search and is not saved. A seller's pin is the point the seller sets by hand. The monthly limit on map loads that exists today also covers lookups.

### Search in words and near me

Built today: one box reads a sentence in English, Hindi or both and turns it into filters, such as "2 bhk shankar nagar under 40 lakh". It uses fixed rules, so it is quick and costs nothing for each search. It does not know "near me" yet.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-SRC-1 | "Near me", "mere paas" and "मेरे पास" search around the buyer | Given "2 bhk rent near me under 15000", then the filters are rent, 2 bedrooms, up to ₹15,000 and the buyer's surroundings |
| P-SRC-2 | A button beside the box does the same without words | Given a tap on "Near me", then nearby results appear |
| P-SRC-3 | The browser asks for the position only after such a search or tap | Given a first visit, then nothing is asked |
| P-SRC-4 | Without permission the buyer chooses a locality instead | Given a refusal, then the box for a place opens and the other filters stay |
| P-SRC-5 | What was understood is shown as filters that can be removed | Given a wrong guess, then one tap removes it |
| P-SRC-6 | The buyer's position is not stored, and it is rounded to about 500 m in the web address | Given a copied link, then it does not show where the buyer stands |

The distance starts at 5 km and can be changed. Sentences that were not understood are kept without the person's identity and without long numbers, for 90 days (start), so that the rules can be improved.

### Hexagons

H3 is used for grouping, not for exact distance.

| Use | Cell size, average edge |
| --- | --- |
| Adverts and demand in a city | 8, about 0.5 km |
| Adverts with a large radius | 7, about 1.4 km |
| Prices and counts of a region on the map | 5 to 7 |

Cells are computed in the server with `h3-js` and saved as plain numbers. The database that `pnpm dev` starts has no extra extensions, so this keeps the simple start. An advert's area is saved as a set of cells, which makes "which adverts cover this pin" one index lookup. The exact distance is then checked with the present code.

A hidden pin is never turned into a cell that others can see. The centre of its learned area is used, or the centre of the town or village when the area has fewer than three listings, because the centre of one or two pins would give the pin away.

### Proof of scale

Load all places of Chhattisgarh and one million test properties, and two million before the India phase, then repeat the measurements of [18](18-speed.md). Targets: 95% of searches within 500 ms and of place suggestions within 100 ms.

## 11. Reports, feedback and error pages

Built today: reports with a number and deadline, appeals, a page for a missing address and one for a server fault.

| Part | Content |
| --- | --- |
| Report | One button on every photo, listing, message, seller and advert. Reasons: false photo, wrong price, already sold, not the owner, asked for money, offensive, other |
| False photo | The photo is marked "being checked" after a credible report. A reviewer removes it, or clears it. Upheld cases count against the seller, and serious fraud ends in a ban by two people |
| Feedback | Separate from reports: a rating, a comment, the page, and a picture if wanted. Staff list with states |
| Error pages | Missing, removed or sold with similar homes, not allowed, signed out, too many requests, server fault, no connection, maintenance |
| Empty results | Names the filter that removes most and offers nearby places |

Many reports from linked accounts never remove a listing by themselves.

## 12. Features of the large portals

| Feature | State |
| --- | --- |
| Buy, rent, commercial, projects, map, filters, alerts, compare, price trends, calculators, reviews of places | Built |
| Owner, broker and builder accounts, bulk import, lead list | Built |
| Local services, sponsored places, fee for each listing | This plan |
| PG and co-living, a call back for owners | This plan, at launch |
| Home loan enquiries, rent agreement, property management | Later, each with a partner |
| Selling one enquiry to many brokers, repeated sales calls | Never |

### PG and co-living

A new property type, for rent only. One listing is one house, with a fee like any other listing.

- It holds room kinds by sharing (single, double, three or more), each with its monthly price for a bed, deposit and free beds.
- It says what is included, such as meals, laundry, cleaning and internet, and the house rules, such as closing time and notice period.
- It says whether the house is for women, for men or for everyone, and this can be filtered. This is the only exception to the rule that no filter says who may live somewhere. Religion, caste and region stay forbidden, here too. The lawyer confirms the exception.
- Search shows the lowest price for a bed. The seller confirms free beds with the usual question about availability.
- The operator proves the right to the house by a title, or by a lease with the owner's consent. This is a new role of a seller with a kind of paper of its own.
- A house can be a PG and be for sale by its owner at the same time. The PG is one offer on that property.

| ID | Requirement | Acceptance test |
| --- | --- | --- |
| P-PG-1 | Prices are for a bed and say so | Given a double room at ₹6,000 a bed, then the card says "₹6,000 a bed" |
| P-PG-2 | A full house leaves search | Given no free bed, then it is hidden until the operator changes that |
| P-PG-3 | A flat search never shows a PG | Given a search for flats to rent, then no PG appears |

### Call back for owners

An owner can ask staff to call, with a subject and a time between 9 am and 8 pm (start). The request goes to a staff list, the oldest first. Only the staff member who takes it sees the number, and the view is recorded. Buyers, brokers and advertisers do not have this button. One open request for each owner at a time.

### Customer care

Everyone can reach customer care: buyers, owners, brokers and advertisers.

- A Help page answers the common questions first: listing, approval, payment, refund, sign-in.
- Below them, "Write to us" opens a request with a subject and a number. The answers come on the site and as a notice, and the person sees the state: open, answered or closed.
- Someone who cannot sign in can write by email. The page shows this address, the working hours and the name of the grievance officer.
- Staff see one list, the oldest first, with the listing or payment that it is about. A complaint about a person or listing is moved to the reports with its deadline.
- There is no public phone line at first, because someone must answer it. Owners have the call back. A care number can be added in the settings when there are staff for it.

### Navigation

The menus of 99acres and MagicBricks were read on 30 December 2026. We follow their structure, not their design or text. The city is chosen first and stays chosen, and every link below keeps it.

| Menu | Beneath it |
| --- | --- |
| Buy | Types (flat, house, plot, farmland, shop, office), budgets, ready to move, from owners, new projects |
| Rent | Types, budgets, furnished, available now, from owners |
| PG | Women, men, everyone, by sharing, budgets |
| Commercial | Buy, rent |
| Projects | New, being built, ready |
| Services | Interiors, painters, movers and other local advertisers, by category |
| Prices and tools | Prices by locality, estimate, loan payment, cost of buying, area converter, guides |
| List your property | Owner, broker, builder, prices of a listing, call back for owners |

The budgets come from real prices in the chosen city, not from the large cities. On a phone the menu is one list that opens in steps, with Search, Saved, List, Messages and Account always at the bottom. [99acres forbids automated collection](https://www.99acres.com/info/terms-and-conditions) without written permission, so no listing, photo or contact is copied.

## 13. Speed and technology

The present stack stays: Astro, React, Node.js and PostgreSQL. Nothing that is built today may be lost for speed. In the project's own test 95% of property pages took up to 38 ms and searches in a place up to 84 ms, with a million properties. Another language would not make the database or the visitor's connection faster.

The work is in the browser:

1. **Less JavaScript.** Public pages send 84 to 103 kB today. About 65 of it is React, loaded on every page at least for the header. The header becomes plain HTML with a small script, so that React loads only when a part of the page needs it. Preact, a smaller library for the same components, is a second step, taken only if the target is missed and every browser test passes with it: [one project](https://github.com/consciousclarity/gustalerecetas/pull/637) went from 67 to 6 kB for this part. Some React 19 functions are missing there. Target: under 40 kB (start).
2. **Later start.** Every interactive part starts at once today (`client:load`). Parts lower on the page start when they are seen, rare ones on a tap, and the header asks for the state of the account without React. The window for calls loads only for people who are signed in already, which stays.
3. **Next page ready.** A link is fetched when the pointer rests on it or the finger touches it. [Astro has this](https://docs.astro.build/en/guides/prefetch/) and holds back on slow connections and with data saver.
4. **Photos from India.** They are WebP in three sizes already. What is missing is a content network. A free Cloudflare plan is not taken for granted: [one test on Airtel](https://deepakness.com/blog/cloudflare-india-routing/) was served from France, with 133 ms against 36 ms. Cloudflare and Bunny are both measured on Jio, Airtel and BSNL before the choice.
5. The map loads on request.
6. The largest part of a page appears within 2.5 s on a mid-range phone, checked on each change.

On the server:

1. The monthly figures and the trust report slowed pages to about 0.4 s while they ran. They run at night, in smaller parts, or on a copy of the database.
2. The answers for public pages are kept for five minutes and dropped when a listing changes. This is built. The page itself is still put together for each visitor. A trial shows whether keeping the whole page helps.
3. Reads by a fixed key use named prepared statements. One [test with Fastify](https://dev.to/rudratosh/fastapi-vs-nodejs-vs-bun-one-postgresql-setting-was-worth-up-to-31-no-runtime-changed-4b1h) gained 10%. Searches keep a plan of their own each time, because their filters differ too much.

**Other languages, looked at on 30 December 2026.**

| Choice | Finding |
| --- | --- |
| Blood | Public since 22 December 2026. Its [own page](https://github.com/anomalyco/blood) says early pre-alpha, no compatibility before 1.0, and cryptography not to be used in production. Windows is experimental. Not for this site now; looked at again after 1.0 and a security audit |
| Go or Rust | Faster at computing, but in one [small test with PostgreSQL](https://github.com/tappe9/simple-api-benchmark) the mean was 1.8 and 2.2 ms against 3.1 ms for Fastify. A visitor does not notice 1 ms. The server is about 42,000 lines that would be written and tested again |
| Bun | Faster than Node.js in some tests and slower in others. It runs mostly the same code, so it can be tried in the load test without a rewrite. We found nothing on whether the job queue, pg-boss, works with it |

One part is moved to Go or Rust only when a measurement shows that the processor, not the database, holds it back. The parts that compute most, pictures and video, already use native programs.

### Less storage

Built today: the uploaded original is deleted once the smaller copies are made. A video is kept in 720p and 480p with a limit on its data rate.

1. The largest photo size becomes AVIF, reported at [about 20% smaller than WebP](https://imgcruncher.com/blog/avif-vs-webp-2026), and the two small sizes stay WebP. Nothing is stored twice: the few browsers without AVIF show the middle size. Quality and time are tried on real photos first.
2. Ninety days after a listing is sold or removed (start), its photos and videos are deleted, except one small photo for the record. Today they stay for a year. That stays so for a home that was let, because it is often listed again. An open complaint, an appeal or a legal hold stops the deletion.
3. The video that proves the place is deleted 90 days after the decision (start). The result, position and time are kept.
4. The limits on photos, videos, 360 views and 3D models stay as they are today ([08](08-screens.md)). An earlier idea of 20 photos and one short video would have taken features away. Storage for each account is limited already.
5. Database: large tables that only grow, such as messages and advert views, are split by month, as the audit records are today. Single advert views already become daily totals and are deleted after two days.

The rules on keeping data in the documents and the law come before these periods.

### Accounts and traffic at a large size

| Subject | Today | Still to do |
| --- | --- | --- |
| Accounts | Sessions that can be ended, passkeys for staff, offices with members and invitations, a list of own sessions, row rules in the database | One button "Sign out everywhere". The list of own sessions exists and ends them one at a time |
| Sudden traffic | Limits on requests, kept in PostgreSQL | Ready pages from the content network, so most visitors never reach the server. The limits move to memory if the load test shows that they slow the database |
| Many connections | PgBouncer settings, copies for reading | Tried with 20,000 live connections |
| Failure | Backups, alarm rules, return to the former version | A standby database from the Chhattisgarh phase. On one server a fault stops the site, so no uptime is promised before that. Then the goal is 99.9% a month (start) |
| Security | Papers and pictures scanned, supplier secrets kept from the website | A test by an outside company before fees are switched on |

## 14. Rules that apply

This is a list for the lawyer, not legal advice.

- **RERA.** The definition of an agent includes introducing buyers and sellers [through any medium](https://ksandk.com/newsletter/maharashtra-real-estate-and-maharera-order/) for a fee. The client asks a lawyer whether the business must register.
- **Online trade.** The [E-Commerce Rules of 2020](https://www.khaitanco.com/sites/default/files/2026-03/Consumer%20Protection%20(E-Commerce)%20Rules,%202020.pdf) reportedly ask for a named grievance officer, a contact person living in India, complaints acknowledged in 48 hours and settled in one month, the legal name and address of the business on the site, details of the seller, and an explanation of the ranking. We found no exception for small companies. How much of an owner's name and address must be shown is a question for the lawyer, because contacts are never shared.
- **Dark patterns.** No nagging, hidden adverts, hidden charges or difficult cancelling. A yearly check by the business itself, with a public statement, is reportedly required from 1 January 2027.
- **Terms and privacy text.** They must cover message checks, held messages, bans and appeals, the meaning of the badge, the seller's duty to mark a sale, automatic renewal, refunds and advert budgets. The terms and the site call the service free today and promise 30 days' notice of any charge (the number is a draft).
- **Personal data.** Main duties reportedly start on 13 May 2027. Checking messages needs a clear notice, and possibly consent.
- **Farmland, tribal land and stamp duty.** The state's rules in the code are not reviewed yet.

## 15. Hosting

**Prototype.** On the developer's computer with `pnpm dev`. It costs nothing. The development mode shows sign-in codes on the page and has known staff numbers, so it is never put on the open internet as it is.

**Launch.** One virtual server in India with 8 GB of memory runs everything: website, API, worker, PostgreSQL and the malware scanner. This size is an estimate, to be confirmed by the load test. Shared web hosting cannot run it.

| Choice | Reported cost each month | Remark |
| --- | --- | --- |
| Hostinger KVM 2, 8 GB | ₹779 at first, ₹1,199 on renewal, before tax | Chosen. The first price needs two years paid ahead. Confirm the Indian data centre before paying |
| AWS Lightsail Mumbai, 8 GB | $44, about ₹4,930 with tax | Same work, about three times the price |
| AWS Lambda with a small managed database | About $20 to $100, without live connections or the worker | Needs a rewrite of chat, calls and the worker |

Lambda itself is almost free at a small size. The database, the network parts around it and the live connections are not, and this site holds connections open for chat and has a worker that never stops.

**Keeping it low.** Photos and encrypted backups go to an S3-compatible store with a free allowance, such as Cloudflare R2, reported at 10 GB free and no charge for traffic. Its place of storage must be checked first. Videos are the largest cost: only smaller copies are kept, and each account has a limit. Codes cost money each time, so people stay signed in on their own device and are offered a passkey after the first code. At the renewal price with tax, about eight paid listings pay for the server.

### Working at the size of India

The measure is 99acres, which reportedly had [1.49 million listings](https://www.medianama.com/2026/10/223-info-edge-q2-results-profit-rises-87-percent/) in the whole country in autumn 2026, and about 2,650 for sale in Raipur earlier that year. We build for 2 million live listings. The project was measured with 1 million properties on one laptop, so the design is near the goal, but real servers and visitors are still to be tried.

| Part | Raipur | Chhattisgarh | India |
| --- | --- | --- | --- |
| Website and API | One server | Two servers | Several copies in managed Kubernetes, more at busy hours |
| Worker | Same server | Own server | Media, notices and calculations apart, each with its own number of copies |
| Database | Same server | Own server with a standby | Managed PostgreSQL with a standby and copies for reading |
| Files | Object store with a content network | The same | The same |
| Live chat | Events through PostgreSQL | The same, tried with 20,000 connections | A message broker if that test fails |
| Search | PostgreSQL | The same | The same, and a search engine only if measurements ask for it |
| Approval | Everything by hand | Everything by hand | By hand for sellers without the badge, plots and flags. Samples for verified sellers |

**Containers and Kubernetes.** The website, API and worker are packed as containers from the first launch, so the same package runs on one server and later in Kubernetes. Kubernetes itself starts when more than three application servers are needed. Before that it takes memory and care and gives nothing. A managed one costs about [$84 to $180 a month](https://hostingx.solutions/articles/cheapest-managed-kubernetes) for a small start, against ₹1,199 for the first server. The database stays outside the cluster. This replaces the earlier decision in the architecture document.

**Watching it.** Grafana from the first launch. The program already gives its counts and has alarm rules for Prometheus. Four boards are needed: visitors and speed, database, work that waits, and business figures such as new listings, waiting approvals, payments and held messages. The free Grafana Cloud reportedly takes [10,000 series and keeps 14 days](https://monitoringcost.com/grafana-cloud-pricing). Only counts are sent there. Logs can hold personal data and stay on our server.

A new state opens only when the load test for its expected size has passed, its rules are reviewed, and approvals are done within one day.

### Sign-in codes

WhatsApp first, then SMS when the person has no WhatsApp or the code does not arrive within 30 seconds (start), or email. Passkeys are offered after the first sign-in and cost nothing. A WhatsApp code reportedly costs [₹0.115](https://quickauth.in/blog/otp-cost-india) before tax, against ₹0.11 to ₹0.25 by SMS. It needs a WhatsApp Business account approved by Meta. The SMS sender must still be registered, because it is the way back. The present limits on codes count both ways together. An owner who lives abroad signs in by email, which works today. Foreign mobile numbers are accepted once WhatsApp codes run.

### Before launch, besides the program

| Subject | What is needed |
| --- | --- |
| First listings | An empty site brings no buyers. Aim for 200 real listings in Raipur (start) before it is advertised, from owners, builders and brokers whom the client's staff approach. Staff may enter a listing for an owner who agrees. Nothing is copied from other portals |
| Staff | The client does approvals and complaints at first, and his staff take over later, each with an own account and role. Working hours are shown, and the site promises only what they allow. Two administrators are needed from the first day (section 4), so the client names one trusted person before launch. Each has a passkey on two devices, or one lost phone stops all staff work |
| Backups | A backup is restored on another machine before launch and every three months (start), and the time it takes is written down |
| Checks by hand | No company for identity checks is connected, so staff look at every identity card. The first listing of an owner means three decisions: identity, ownership paper and approval. The time is measured in the prototype |
| Accounts | Domain, email that reaches inboxes, WhatsApp Business, SMS sender, Google Maps, payment company and hosting, all in the name of the client's business. Several need its registration papers and take time, so they are started early |

## 16. Order of work

Each step ends with tests, and the site runs after every step.

Before step 1 come the first three trials of section 17, so that new screens are built the light way from the beginning.

**Keeping what works.** All tests run before the first change, to know the starting point. Each speed change is made alone, measured, and kept only if all tests still pass and it is faster. It has its own commit, so it can be taken back alone. Changes to the database add first and remove later. New behaviour that can fail, such as fees or the language model, has a switch.

1. Official places down to town and village, areas learned from listings, spelling rules, the buyer's city, order of matching, cells, search near me, the note and search by distance with Google Maps.
2. The three gaps of section 3 first. Then the side list of sellers, owner first, approval, confirmed deals and the badge, rules for brokers and plots, PG and co-living, call back for owners.
3. Message checks.
4. Capture on the spot, review page, false photo flow.
5. Advertisers and local adverts.
6. Listing fees, prices for many listings, upload of a whole society, reminders, sponsored places, payment company. Switched off until the client starts charging.
7. Navigation, home page, error pages, feedback, customer care, less JavaScript.
8. WhatsApp codes, containers, Grafana boards, load test, security review, prototype, then launch.

## 17. Migrations and trials

### Must be done

These are needed for the plan and are not in question. Each is built in the step named, with numbered SQL files where the database changes. New columns and tables come first, old ones go only after the new code has run without fault. Each is tried on a copy with data, with a way back.

| ID | Migration | Step |
| --- | --- | --- |
| M-1 | Places: official states, districts, tehsils, villages and wards, with the 25 Raipur places kept | 1 |
| M-2 | Areas learned from listings, corrected sound keys worked out again for all names, H3 cells for all pins | 1 |
| M-3 | Map supplier: Google Maps beside Mappls, chosen by a setting | 1 |
| M-4 | The last check `approval`, with waiting photos and texts. Offers that are live stay live | 2 |
| M-5 | Confirmed deals, the badge, PG as a property type, call back | 2 |
| M-6 | Held messages, with reason and review | 3 |
| M-7 | Captures with position and time, and the state "being checked" for photos | 4 |
| M-8 | Advertiser role, businesses, areas and clicks. The counting of views is used again | 5 |
| M-9 | Paid places for each listing, price table, renewals. Present plans and invoices stay readable | 6 |
| M-10 | Customer care requests and feedback | 7 |
| M-11 | WhatsApp as a way to send codes, containers, Grafana | 8 |
| M-12 | Every use of a locality moved to an official place and an optional learned area, by the table in section 10 | 1 |
| M-13 | Titles and consents that end with a sale, joint owners, claims without an offer, price range and last day of a consent. Consents given before stay valid for six months | 2 |
| M-14 | State rules: land checked "only when flagged", and broker registration by kind of property | 2 |
| M-15 | Sponsored places and suggested picks. The property adverts of today are switched off, their bills stay readable | 6 |

### Trials, each in its own branch

A trial answers one question. One bullet is one branch, started from the newest `main`, and nothing else is changed in it.

1. Before the first trial, all tests run on `main`, and the page sizes and times are written down as the starting point.
2. The same measurement runs on the branch, on the same machine with the same data, three times. The middle value counts.
3. The branch is merged only if the expectation is met, all tests, lint, type check and build pass, and no feature is missing. Otherwise it is closed.
4. The result goes into [18](18-speed.md), also when the trial failed. After a merge the next trial measures its starting point again.

**Before step 1**

- `trial/plain-header`: header as plain HTML with a small script. The window for calls stays as it is, only for signed-in people. Expected: pages without other interactive parts, such as legal text, send under 25 kB of JavaScript instead of 84, and calls still ring.
- `trial/later-parts`: parts start when seen or tapped. Expected: home, search and property send at least 20% less JavaScript on opening, and a tap made while a part loads is not lost.
- `trial/prefetch`: the next page is fetched on hover or touch. Expected: the next page appears at least 30% sooner, with at most 20% more requests to the server and none with data saver on unless the link is tapped.

**When its step comes**

- `trial/avif`: largest photo size as AVIF, on 50 real photos. Expected: at least 15% smaller, no difference seen side by side, and a new photo is still ready within the target of 120 s.
- `trial/page-cache`: whole pages kept for visitors who are not signed in, on top of the kept answers of today. Expected: at least three times as many property pages a second, a changed price or closed listing is right within 10 s, as today, and no page ever shows another person's data.
- `trial/prepared-reads`: named prepared statements for reads by key, also through PgBouncer. Expected: at least 5% more requests a second and no slower search.
- `trial/report-load`: monthly figures and trust report in small parts or at night. Expected: every page stays within its target while they run, and the figures are the same as before.
- `trial/month-parts`: messages and advert views split by month, on a million properties. Expected: old months are removed in under one second, and chat is no slower.
- `trial/message-model`: the language model for chat, on 500 labelled messages. Expected: it finds at least 90% of evasion and holds at most 2% of honest messages.

**Before launch**

- `trial/content-network`: Cloudflare and Bunny from phones on Jio, Airtel and BSNL. Expected: a photo starts within 100 ms for 75% of tries. The cheaper one that meets this is taken.
- `trial/live-connections`: 20,000 open connections on a server like the real one. Expected: a message arrives within one second for 95%. If not, a message broker is tried.

**Only if needed**

- `trial/preact`: only if pages still send more than 40 kB after the first two trials. Expected: under 40 kB, and every browser test passes unchanged.
- `trial/bun`: only if the processor is the limit in the load test. Expected: at least 25% more requests a second, the job queue works, and memory does not grow in three days.

The expected values are first guesses (start). They are set before a trial begins and are not changed after its result is known. A trial that deletes data runs only on a copy.

## 18. Still open

1. Which payment company, after quotes.
2. The current price of Google Maps for India, and a spending limit.
3. The name of the site. "Naksha" stays for the prototype. The central government runs a land survey of cities called [NAKSHA](https://naksha.dolr.gov.in/NakshaPortal/), with an [app of the same name](https://play.google.com/store/apps/details?id=com.dolr.naksha), so people could take the site for an official one. Another name is advised before the domain is bought. The trademark register has not been searched.
4. The lawyer's answers to section 14, and the accountant's on GST.
5. Whose name is shown as grievance officer. The client's, unless he names someone else.
6. Who the second administrator is. Nobody is named yet. The prototype works with two test accounts, but no state can be opened on the real site until there is a second person (section 4).

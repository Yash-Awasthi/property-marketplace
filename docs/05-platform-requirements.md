# Requirements: accounts, search, conversations, trust and staff

Status: draft 1, 24 December 2026. Completes [03-requirements.md](03-requirements.md), which covers property, offers, location, media and rent. Numbers marked (start) are settings to tune in the pilot.

## 1. Accounts and consent

| ID      | Requirement                                       | Acceptance test                                                                                                                           |
| ------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| R-ACC-1 | Sign in with a one-time code or passkey           | Given a correct code within 5 minutes, then the person is signed in. Given an old or used code, then it is refused                        |
| R-ACC-2 | Code requests and attempts are limited | Given 5 wrong attempts, then that code stops working. Given 5 requests in an hour (start), then the browser solves a small task before the next one |
| R-ACC-3 | The reply does not reveal who has an account      | Given a known and an unknown number, then both see the same message                                                                       |
| R-ACC-4 | Each purpose has its own consent                  | Given a user who refuses marketing, then sign-in and chat still work                                                                      |
| R-ACC-5 | Withdrawing consent is as easy as giving it       | Given alerts are switched off, then no further alert is sent                                                                              |
| R-ACC-6 | Users can see and end sessions                    | Given a session is ended elsewhere, then its next request is refused                                                                      |
| R-ACC-7 | Users can download, correct and delete their data | Given a deletion request, then offers close at once and the user is told what is kept, why and for how long                               |
| R-ACC-8 | Users must be 18 or over                          | Given the confirmation is not given, then no account is created                                                                           |

## 2. Verification

| ID      | Requirement                                                              | Acceptance test                                                                            |
| ------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| R-VER-1 | Another method exists for people who do not use Aadhaar                  | Given Aadhaar is declined, then another accepted document can be used                      |
| R-VER-2 | A badge states what was checked, by which method, when, and when it ends | Given an identity check only, then nothing suggests that ownership was checked             |
| R-VER-3 | Checks expire                                                            | Given an expired broker registration, then the badge disappears and live offers pause      |
| R-VER-4 | A supplier failure never counts as a pass                                | Given the supplier is down, then the result stays pending                                  |
| R-VER-5 | Reviewers give a reason for every refusal                                | Given a refusal, then the seller sees the reason and can reply once with new evidence      |
| R-VER-6 | Reviewers cannot decide on their own listings                            | Given a reviewer opens a case about themselves, then the decision controls are unavailable |

## 3. Search

| ID       | Requirement                                                | Acceptance test                                                                                   |
| -------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| R-SRC-1  | Results obey every filter                                  | Given sale, two bedrooms and up to ₹50 lakh, then no result breaks any of them                    |
| R-SRC-2  | Search works by typing, map area and drawn shape           | Given a drawn shape, then only properties inside it appear                                        |
| R-SRC-3  | Hindi, English and common misspellings find the same place | Given "Shankar Nagar", "Shankarnagar" and the Hindi name, then the same locality is offered       |
| R-SRC-4  | Each property appears once                                 | Given three sellers, then there is one result with the price range and seller count               |
| R-SRC-5  | Going back restores the list, map and scroll position      | Given a visitor opens result 25 and returns, then they are at result 25                           |
| R-SRC-6  | Filters are kept in the web address                        | Given a copied link, then another person sees the same search                                     |
| R-SRC-7  | The default order is explained                             | Given the ranking page, then the main factors are listed in order of weight                       |
| R-SRC-8  | Adverts are labelled and separate                          | Given an advert, then it is marked and never counted as a normal result                           |
| R-SRC-9  | Alerts respect the chosen frequency                        | Given a daily alert, then at most one message is sent each day. Sold properties are left out      |
| R-SRC-10 | No results is a useful page                                | Given no match, then the filter that removes most results is named and can be relaxed in one step |

Default order (start): match to the search, checks passed, how recently availability was confirmed, completeness, then newest. Payment has no effect on it. At most three labelled places stand above it, sponsored or suggested.

## 4. Conversations, calls and visits

| ID       | Requirement                                             | Acceptance test                                                                                                            |
| -------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| R-CON-1  | A sent message is never lost or repeated                | Given the connection drops while sending, then after reconnecting the message appears once on both sides                   |
| R-CON-2  | Messages keep their order                               | Given both people type at once, then both see the same order                                                               |
| R-CON-3  | States are honest                                       | Given a message not yet saved by the server, then it shows "sending", not "sent"                                           |
| R-CON-4  | Phone numbers are not shown                             | Given any page or network reply, then the other person's number is absent                                                  |
| R-CON-5  | A call needs the other person's permission              | Given permission is off or withdrawn, then the call button is unavailable and the server refuses the request               |
| R-CON-6  | Blocking is immediate and complete                      | Given A blocks B, then B cannot message, call or book visits with A from any offer                                         |
| R-CON-7  | Risky messages carry a warning                          | Given a message asks for a gate pass fee, one-time code or QR payment, then a warning appears before the reader acts       |
| R-CON-8  | New accounts are limited                                | Given an account less than 24 hours old, then it can start at most 10 conversations a day (start)                          |
| R-CON-9  | Both sides confirm a visit                              | Given one proposal, then no visit exists until the other accepts. Changes need fresh acceptance                            |
| R-CON-10 | Calls need a checked seller | Given a seller without an identity check, then calls are not offered. A buyer needs a confirmed phone, and an identity check only if the seller asks for one |
| R-CON-11 | Visit details can be shared with a trusted person       | Given sharing is chosen, then a private link shows time, place and the other person's first name, and ends after the visit |
| R-CON-12 | Quiet hours apply                                       | Given it is 9 pm to 8 am (start), then calls are not offered unless both agreed                                            |
| R-CON-13 | A frozen property stops new contact                     | Given an ownership dispute, then new conversations are refused with a neutral explanation                                  |

## 5. Trust, complaints and support

| ID      | Requirement                                      | Acceptance test                                                                                                                                                                     |
| ------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-TRU-1 | Anyone can report a listing, message or person   | Given a visitor without an account, then a listing can still be reported                                                                                                            |
| R-TRU-2 | Every report gets a number and visible deadline  | Given a report, then the person sees its number, status and latest reply                                                                                                            |
| R-TRU-3 | Legal timers start by category                   | Given a complaint of intimate or impersonating content, then its deadline is 2 hours. Given a general complaint, then it is acknowledged within 48 hours and resolved within 7 days |
| R-TRU-4 | Late cases rise automatically                    | Given 75% of the time has passed, then a senior person is alerted                                                                                                                   |
| R-TRU-5 | Decisions can be appealed once                   | Given a removal, then a different reviewer hears the appeal                                                                                                                         |
| R-TRU-6 | False reports cannot remove a competitor         | Given many reports from linked accounts, then the listing is reviewed but not removed automatically                                                                                 |
| R-TRU-7 | Reviews come only from confirmed visits or deals | Given no confirmed visit, then no review can be written. The reviewed person can reply once                                                                                         |

## 6. Staff console

| ID      | Requirement                                  | Acceptance test                                                                            |
| ------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| R-ADM-1 | Every staff action is recorded with a reason | Given a private document is opened, then the person, time and reason are in the audit log  |
| R-ADM-2 | Access follows the role                      | Given a support worker, then ownership papers and private chats are unavailable            |
| R-ADM-3 | High-impact actions need two people          | Given a property merge or permanent ban, then a second person must approve                 |
| R-ADM-4 | Queues show the most urgent first            | Given several cases, then the nearest legal deadline is at the top                         |
| R-ADM-5 | State rules are edited as versions           | Given a change, then it needs a source, reviewer and start date, and old versions remain   |
| R-ADM-6 | Staff cannot act as a user                   | Given any staff role, then there is no way to send messages or edit offers as someone else |

## 7. Notifications

| ID      | Requirement                               | Acceptance test                                                          |
| ------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| R-NOT-1 | Users choose the channel for each type    | Given SMS is off for messages, then only the chosen channels are used    |
| R-NOT-2 | Security notices cannot be turned off     | Given a new device signs in, then the user is told                       |
| R-NOT-3 | Repeats are prevented                     | Given a job runs twice, then one notification is sent                    |
| R-NOT-4 | Private details stay out of notifications | Given a new message, then the SMS says there is one but not what it says |

## 8. Advanced features

These complete the features above.

| ID       | Feature | Requirement                                         | Acceptance test                                                                                                                               |
| -------- | ------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| R-ADV-1  | A7      | Live video check for vacant land and remote sellers | Given vacant land, then it cannot go live until a trained reviewer completes the video check. Staff visit too when a reviewer is in doubt, or for all land when the state's rules say so                                                  |
| R-ADV-2  | B9      | Staff site visit                                    | Given a completed visit, then dated photos taken near the pin appear with the visitor's staff reference                                       |
| R-ADV-3  | D5      | Referral to a lawyer or surveyor                    | Given a referral, then any payment to us is disclosed and the user can choose someone else                                                    |
| R-ADV-4  | D6      | Land record lookup                                  | Given a result, then source and date are shown with a warning that it is not a certified copy                                                 |
| R-ADV-5  | E5      | Distance to places                                  | Given a chosen workplace, then travel distance is shown and can be used as a filter                                                           |
| R-ADV-6  | E6      | Comparison                                          | Given up to four properties, then the same facts appear side by side and missing facts say so                                                 |
| R-ADV-7  | E7      | Price trends                                        | Given fewer than 30 records in an area (start), then no trend is shown. Asking prices are never called sale prices                            |
| R-ADV-8  | F7      | Video call                                          | Given a poor connection, then the call drops to audio before it ends                                                                          |
| R-ADV-9 | F8 | Masked phone call. The work around it is built, the adapter for a licensed provider is not | Given a call to an ordinary phone, then neither person sees the other's number |
| R-ADV-10 | F9      | Recording                                           | Given either side has not agreed, then recording cannot start. Given agreement is withdrawn, then it stops                                    |
| R-ADV-11 | G1      | Fee for listings                                    | Given charging is switched off, then no price or payment is asked for. Given it is on, then the full price with tax is shown before payment |
| R-ADV-12 | G2      | Refunds                                             | Given a stated promise is missed, then the refund starts without a request and its progress is visible                                        |
| R-ADV-13 | G3      | Cancellation                                        | Given a plan bought in three steps, then it can be cancelled in three or fewer                                                                |
| R-ADV-14 | G8      | Public trust report                                 | Given a month ends, then the figures and how they were counted are published, including poor results                                          |
| R-ADV-15 | G9      | Adverts of local businesses                         | Given an advert, then it runs only after the business and the advert are approved, and carries an advert label                               |

## 9. Quality rules for every feature

| ID      | Requirement                                                                 | How it is checked                                                             |
| ------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| R-QLT-1 | A feature includes database, server, screen, permissions, errors and tests  | Review of each change |
| R-QLT-2 | Pages meet the speed targets on a mid-range phone and slow connection       | Automated page test                                                           |
| R-QLT-3 | Every action shows progress, success or a useful error                      | Browser tests, including failure cases                                        |
| R-QLT-4 | All screens work in Hindi and English, by keyboard and with a screen reader | Automated and manual checks against WCAG 2.2 AA                               |
| R-QLT-5 | A typed form is not lost on refresh, crash or lost connection               | Browser test                                                                  |
| R-QLT-6 | The site works from 320 pixels wide                                         | Screen tests at 320, 375, 768 and 1280 pixels                                 |

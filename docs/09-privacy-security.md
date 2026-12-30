# Privacy and security

Working document for the privacy assessment, incident plan and lawyer review. The controls are described in [04-architecture.md](04-architecture.md), sections 8 to 10. `apps/server/src/retention.ts` holds the period of every table, and `manage retention` prints what is due.

## 1. Personal data we use

| Data                        | Why                                 | Who sees it                                              | Kept                                                                                                     |
| --------------------------- | ----------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Phone, email | Sign-in, security and chosen alerts | The person. Never other users | Not usable after seven days, kept encrypted for one year, then erased |
| Phone, email of a banned person who deletes the account | A ban does not end by deleting the account | Nobody. Only a keyed hash is stored, and it refuses a new account | One year after the deletion |
| Name                        | Shown in chat and on offers         | People they contact, and visitors for sellers            | With the account                                                                                         |
| Identity result | Trust and safety | Others see only that it passed, and when | Until one year after the account ends or a newer check replaces it. It must be renewed after two years, a business check after one |
| Ownership documents | Check the right to sell or rent | The uploader, and a reviewer with a case | One year after the check or offer closing, whichever is later. Longer under a legal order or an open case |
| Property location and media | The listing itself | Public. The exact place only with the seller's yes | While listed. Photos and videos go 90 days after a sale or a removal, except one small photo, and all of them after a year. History is kept without personal details |
| Device location | Placing the pin, if allowed | Nobody. Only the chosen pin is saved | Not kept separately |
| Messages                    | Communication and complaints        | The two people. Staff only after a report or legal order | One year after the last message                                                                          |
| Reports and appeals         | Complaints and safety               | The reporter and staff                                   | One year after the decision                                             |
| Call details                | Safety and faults                   | The two people and limited staff                         | One year                                                                                                 |
| Recordings                  | Only if both agree                  | The two people. Staff in a dispute                       | One year                                                                                                 |
| Visits and shared links     | Safety                              | The two people and the chosen trusted person             | One year. The link ends after the visit                                                                  |
| Payments and invoices       | Tax and refunds                     | The person and finance staff                             | As tax law requires                                                                                      |
| Device and access logs | Security and legal duties | Security staff | One year |
| Known browser cookie | Tells a new device from a known one at sign-in | Only a hash is stored | While the browser keeps it, or until the phone number or email of the account changes |
| Security events             | Security and legal duties           | Administrators, with a recorded reason                   | One year                                                                                                 |
| Nominee's name and contact  | Acting for a person who cannot      | The person. Support, with a recorded reason              | With the account                                                                                         |
| Records under a legal order | Legal duty                          | Reviewers                                                | Until the hold ends                                                                                      |

We do not collect religion, caste, contacts or continuous location, and we do not store Aadhaar numbers or card details. Whether land has a tribal owner is asked only to apply land law. It is treated as sensitive, shown only to reviewers, and never displayed or used for search.

Periods follow the one-year minimum in [DPDP Rule 8(3)](https://dpdprules.org/rules/8). The lawyer must confirm them.

## 2. Privacy risks

Risk is judged before and after controls: low, medium or high.

| Risk                                | Before | Control                                                                                           | After  |
| ----------------------------------- | ------ | ------------------------------------------------------------------------------------------------- | ------ |
| Ownership papers leak | High | Encrypted with their own key, 5-minute links, pages carry the reader's name, every view recorded, opened only for a named case | Medium |
| Exact pin puts an occupant at risk | High | Exact place only with the seller's yes, unit number hidden until a visit is confirmed, no "empty now" wording | Medium |
| Phone numbers are collected by bots | High   | Numbers never sent to browsers                                                                    | Low    |
| Staff look at private chats | High | Only for a named case, 30 minutes at a time, recorded. The 21st opening in an hour warns the administrators | Low |
| Harassment after contact            | High   | Permission to call, blocking, limits, quick reports                                               | Medium |
| Automated scam check is wrong       | Medium | Warns first, a person decides on bans, appeal available                                           | Low    |
| Supplier loses data                 | High   | Least data, contract, location check, deletion proof                                              | Medium |
| Tribal ownership answer is misused  | High   | Reviewer-only access, fixed purpose, no display or filter                                         | Medium |
| Data kept too long | Medium | Deleted by the clock every hour, with counts in `system_run` | Low |

The medium risks need a named person to accept them before launch.

## 3. Security checklist before launch

- [ ] Every request in the API is tested against every role, including another person's records.
- [ ] Sign-in, code limits, session ending and staff passkeys are tested.
- [ ] Uploads are tested with harmful, huge, renamed and damaged files.
- [ ] Text from users is shown safely in both languages, chat, email and staff screens.
- [ ] No secrets, phone numbers, messages or documents appear in logs or page code.
- [ ] Website program is confirmed to have no route to the database or private files.
- [ ] Dependencies have no known critical or high flaw without a written decision.
- [ ] Backup restore and key rotation are practised.
- [ ] Payment notices with a wrong signature, repeated or out of order are refused or handled safely.
- [ ] An independent tester has checked the system, and serious findings are fixed and retested.

## 4. Incident plan

| Time            | Action                                                                                     | Person                     |
| --------------- | ------------------------------------------------------------------------------------------ | -------------------------- |
| At once         | Record the time noticed. Contain without destroying evidence                               | On-call engineer           |
| Within 1 hour   | Name an incident lead, judge severity, start the log                                       | Lead                       |
| Within 6 hours  | Report to CERT-In if the incident type is listed. Send what is known and add details later | Security contact           |
| Without delay   | If personal data is affected, tell the people concerned and the Data Protection Board      | Privacy contact and lawyer |
| Within 72 hours | Detailed report to the Board                                                               | Privacy contact            |
| After recovery  | Fix the cause, review within 5 working days, track actions                                 | Lead                       |

The Incidents page for administrators keeps the times, warns before each report is due, and tells the affected people. Reports to CERT-In and the Board are sent by hand.

DPDP breach duties start on 13 May 2027. Plan to follow them from launch.

A message to affected people says what happened, when, what data, likely effects, what we did, what they can do and whom to contact. It is prepared in Hindi and English.

## 5. Supplier check

Before a supplier receives personal data, record: purpose, exact fields, country of storage, sub-suppliers, security evidence, breach notice time, deletion, contract date and how to replace them.

## 6. People to appoint before launch

Grievance officer, privacy contact, security contact, incident lead and a deputy for each. One person can hold more than one role while the team is small, but reviews and high-impact actions still need two people.

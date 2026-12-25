# Build plan

Kept as a record of an earlier step. [master-plan.md](../master-plan.md) has the present order of work, and documents 04, 06, 07, 10 and 17 describe the product as it is.

Status: draft 1, 24 December 2026. The finished product contains all 54 features in [02-product-plan.md](02-product-plan.md). This is the order of work, not a cut in scope.

## 1. Definition of done

A feature is done only when all of these are true:

- [ ] It works from screen to database, with no invented data or placeholder.
- [ ] Permissions are checked by the server and tested for every role.
- [ ] It handles slow, failed, repeated and simultaneous actions.
- [ ] Hindi and English are complete, and it works by keyboard and screen reader.
- [ ] It meets the speed limits on a mid-range phone.
- [ ] Its requirement tests pass, along with all other checks.
- [ ] Logs, alerts and staff tools needed to run it exist.
- [ ] Privacy, retention and audit rules are applied.
- [ ] Documents match what was built.

## 2. Work order

### Stage 0: foundation (M0)

| Work                                                  | Done when                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Repository, strict types, lint, module boundary check | A forbidden import fails the build                                        |
| Local setup of every program and store                | One command starts everything on a clean machine                          |
| Database migrations and tests                         | Both schema files and all rule tests run automatically                    |
| Automated checks                                      | Types, lint, tests, build, scans and page size run on every change        |
| Shared parts                                          | Errors, sign-in guard, request keys, jobs, audit, language, design system |
| Interfaces and test data                              | Every module has an agreed interface and realistic invented data          |
| One thin journey                                      | Sign in, save a draft and see it after a forced restart                   |

### Stage 1: base modules, can run together

| Module                  | Main work                                                | Done when                         |
| ----------------------- | -------------------------------------------------------- | --------------------------------- |
| M1 Identity             | Codes, passkeys, sessions, roles, consent, data requests | R-ACC tests pass                  |
| M3 Property and offers  | Matching, offers, states, history, sellers section       | R-DUP, R-SEL and R-RNT tests pass |
| M4 Land and state rules | Localities, boundaries, Chhattisgarh rule set            | R-STA and R-LOC tests pass        |
| M10 Notifications       | Channels, choices, no repeats                            | R-NOT tests pass                  |
| M11 Media               | Resumable upload, checks, all viewers                    | R-MED tests pass                  |

### Stage 2: user modules, can run together

| Module           | Main work                                     | Done when                                    |
| ---------------- | --------------------------------------------- | -------------------------------------------- |
| M2 Verification  | Identity, ownership, registration, badges     | R-VER tests pass                             |
| M5 Search        | Filters, map, shapes, alerts, official border | R-SRC tests and speed limits pass            |
| M6 Conversations | Chat, calls, permission, visits, safety links | R-CON tests pass, including lost connections |

### Stage 3: trust and business modules, can run together

| Module                   | Main work                                           | Done when                                                |
| ------------------------ | --------------------------------------------------- | -------------------------------------------------------- |
| M7 Trust and support     | Reports, legal timers, fraud queue, reviews         | R-TRU tests pass                                         |
| M8 Billing and campaigns | Plans, payments, refunds, adverts, all switched off | Money tests pass, and nothing appears while switched off |
| M9 Staff console         | Queues, decisions, two-person approval, audit       | R-ADM tests pass                                         |

### Stage 4: remaining features

Build R-ADV-1 to R-ADV-15 inside their modules: live video, site visits, referrals, land records, distances, comparison, price trends, video calls, masked calls, recording, fee, refunds, cancellation, trust report and adverts.

### Stage 5: prove it

Full journeys, load, security, accessibility, recovery and usability tests. Local parts run now. Hosted parts wait for real hosting.

### Stage 6: pilot and launch

Invited users in Raipur, then public launch, then one state at a time.

### Real estate portal stage

Follows the [real estate plan](12-real-estate-plan.md). Order of work:

1. Server replies for the home page, projects, price estimate and locality prices, with photos on cards.
2. Pages for projects, commercial, prices, tools and RERA, and the changed home, search and property pages.
3. Tests and documents.

Remaining, as numbered in the plan: R11 unit types, R12 commercial facts, R13 shared living, R14 locality reviews, R15 price history, R16 rent papers, R17 loans, movers and interiors, R18 registered prices.

### Launch readiness stage

Follows the [launch readiness plan](13-launch-readiness-plan.md). L1 to L12 are built. Its section 6 lists what code cannot finish.

## 3. Needed from outside

| Item                                                                   | Needed before                |
| ---------------------------------------------------------------------- | ---------------------------- |
| 26 interviews in Raipur: 8 buyers, 8 owners, 6 brokers, 4 land sellers | Final screen design          |
| Official village and ward code list, and permission to use it          | Real matching in M4          |
| Survey of India border data, and its terms                             | Public map                   |
| 200 real Raipur addresses                                              | Choosing a map provider      |
| Lawyer's answers                                                       | Pilot                        |
| Company, bank account, tax and RERA registration decisions             | Pilot                        |
| Hosting, domain, SMS registration                                      | Pilot                        |
| Identity, telephony, land record and payment contracts                 | Turning on each real service |
| Appointed officers                                                     | Pilot                        |
| Independent security test                                              | Public launch                |

Building does not wait for these, but real users do.

## 4. Pilot entry checklist

- [ ] All 54 features meet the definition of done. Fee and adverts stay switched off.
- [ ] No open critical or high defect.
- [ ] Hosted failover, restore, load and security tests passed.
- [ ] Chhattisgarh rules and legal pages approved by the lawyer.
- [ ] Support, reviewers and officers are named and trained.
- [ ] At least 100 real, checked properties are ready (start).

## 5. Decision log

| Decision                                                 | Reason                                 | Change it if                                           |
| -------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------ |
| One property, many offers                                | No duplicates, fair comparison         | Never without redesign                                 |
| One database with strict modules                         | Exact rules across property and offers | One module needs its own scaling, shown by measurement |
| Separate programs for website, API and workers           | One failure does not stop the rest     | No reason expected                                     |
| TypeScript throughout                                    | Shared types and simpler staffing      | A measured heavy task needs another language           |
| PostgreSQL for search                                    | Met the speed target in a local test   | 500 ms target is missed at real size                   |
| Payments and adverts built but off                       | Service is free for now                | You decide to charge and the lawyer agrees             |
| Website only                                             | Your decision                          | You ask for mobile apps                                |

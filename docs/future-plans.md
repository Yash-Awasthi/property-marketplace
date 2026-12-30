# Future plans

Only what is not done yet. What the site does today is in [08](08-screens.md), and what people outside must supply or decide is in [questions](questions.md). When a point here is finished, delete it and describe the result in the document it belongs to.

Numbers marked (start) are first guesses.

## 1. To build

| What | Why, and what it needs |
| --- | --- |
| Automatic payment of listing fees | Sellers pay by hand today and are reminded. UPI AutoPay needs a contract, reportedly [notice 24 hours before each debit](https://paymentsecuritypros.com/rbi-e-mandate-framework-2026/), and no PIN up to ₹15,000. The seller agrees to a highest sum, and again when more places would exceed it. A hidden listing, or one whose availability was not confirmed, is never debited |
| Plots inside a registered layout | Only flats and shops can belong to a project today, so a reviewer passes the plots of a registered colony one by one |
| Official places | Import states, districts, tehsils, villages and wards from the [Local Government Directory](https://www.data.gov.in/catalog/local-government-directory-lgd). The import is ready, the data is not. The 25 places of Raipur and the towns of the assembly seats have provisional codes and approximate positions. Every use of a locality then moves to an official place |
| Boundaries of places | In place of a centre and a radius, where one is available. Open map boundaries are under the ODbL, which asks for attribution and can require sharing of a derived database, so they stay in their own tables |
| Menu links for "available now" and for projects by state | Once enough listings fill them |
| A picture with feedback | Once visitors ask for it. It needs the malware scan and a deletion rule for people without an account |
| Home loan enquiries, rent agreement, property management | Later, each with a partner |

## 2. To try

Each trial has its own branch from the newest `main` and answers one question. The same measurement runs before and after, three times, on the same machine and data, and the middle value counts. It is merged only when the expected value is met, all tests pass and no feature is missing. The result goes into [18](18-speed.md), also when it failed.

| Trial | Expected (start) | When |
| --- | --- | --- |
| Largest photo size as AVIF, on 50 real photos. Browsers without it show the middle size | At least 15% smaller, no visible difference, a new photo ready within 120 s | With real photos |
| Lighter forms: load the rarer steps, and the words of errors, only when needed | Sign-in and the listing form under 85 kB of JavaScript. They send 97 and 109 | Any time |
| Language model for chat, on 500 labelled messages | Finds 90% of evasion, holds at most 2% of honest messages | With a key |
| Content network: Cloudflare and Bunny on Jio, Airtel and BSNL. [One test](https://deepakness.com/blog/cloudflare-india-routing/) of the free Cloudflare plan on Airtel was served from France | A photo starts within 100 ms in 75% of tries. The cheaper one is taken | Before launch |
| Bun in place of Node.js | 25% more requests a second, the job queue works, memory does not grow in three days | Only if the processor is the limit |

## 3. Before launch

1. **Load test on a real server**, with the figures of [18](18-speed.md) that are still open: twice the peak for an hour, a jump to ten times, live connections over a real network.
2. **Security test** by an outside company, before fees are switched on.
3. **Backup** restored on another machine, with the time it takes written down. Again every three months (start).
4. **Chat rules** tried on real messages of people who agreed to that. So far they were tried on 500 messages written for the test.
5. **Usability test** as described in [08](08-screens.md#16-usability-test).
6. **Two administrators**, each with a passkey on two devices. With one person nothing can be published.
7. **First listings.** 200 real ones in Raipur (start) before the site is advertised, from owners, builders and brokers whom the client's staff approach. Nothing is copied from other portals.
8. **Alarms.** Choose between a Grafana of our own and the free Grafana Cloud, reportedly [10,000 series kept for 14 days](https://monitoringcost.com/grafana-cloud-pricing). Only counts are sent there. Choose the outside watcher that calls when the site is silent.
9. **Limit of sponsored places** set again from real figures. Today it counts sellers in a city, not searches.
10. **`minimatch`** goes to 11.0.25 after 2 January 2027, when it is seven days old ([GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), moderate). Only our own patterns reach it.

## 4. Growing from Raipur to India

The features stay the same. Places and load change. The goal is two million live listings. 99acres reportedly had [1.49 million](https://www.medianama.com/2026/10/223-info-edge-q2-results-profit-rises-87-percent/) in autumn 2026.

| Part | Raipur | Chhattisgarh | India |
| --- | --- | --- | --- |
| Website and API | One server | Two servers | Several copies in managed Kubernetes |
| Worker | Same server | Own server | Media, notices and calculations apart |
| Database | Same server | Own server with a standby | Managed PostgreSQL with a standby and copies for reading |
| Files | Object store with a content network | The same | The same |
| Search and live chat | PostgreSQL | The same | The same. A search engine or message broker only if a measurement asks for it |
| Approval | By hand | By hand | By hand for sellers without the mark, plots and flags. Samples for the others |

- Kubernetes starts when more than three application servers are needed. A small managed one reportedly costs [$84 to $180 a month](https://hostingx.solutions/articles/cheapest-managed-kubernetes). The database stays outside it.
- On one server a fault stops the site, so no uptime is promised before the Chhattisgarh phase.
- Messages stay in one table: splitting them by month made reading slower ([18](18-speed.md)).
- A new state opens only when the load test for its size has passed, a lawyer has reviewed its rules, and approvals are done within one day.

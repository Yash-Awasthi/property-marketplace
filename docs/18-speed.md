# Speed

What was measured on a full database, what it taught, and what was not measured. The scripts are in [load](../load/README.md).

**The proof is not complete.** Everything here ran on one laptop in December 2026: database, one API process, one worker and the visitors together, with nothing between them. A server like the real one, an hour at twice the peak and a sudden jump are still to be done.

## Mixed use

1,000,000 properties, 2,999,665 offers, 3,752,637 messages, 9 GB. 30 visits a second for a minute: 70% reading, 25% searching, 4% chatting, 1% uploading. 3,272 requests, none failed. Milliseconds.

| Request | 50th | 95th | Target |
| --- | --- | --- | --- |
| Property | 22 | 38 | 300 |
| Place | 7 | 18 | 300 |
| Home. The first visits after a start took up to 2.5 s | 10 | 19 | 300 |
| Chat: list, read, send | 5 to 16 | 8 to 35 | 300 |
| Upload: begin, send, complete | 11 to 26 | 15 to 38 | 300 |
| Search in a place | 26 | 84 | 500 |
| Search in the country | 14 | 107 | 500 |
| Map | 12 | 203 | 500 |
| Search by words | 71 | 120 | 500 |
| New photo processed, without the wait for a person | 3,030 | 4,043 | 120,000 |

While the monthly figures and the trust report were counted on the same laptop, three requests missed their target: property 395 ms, list of chats 455 ms, home 313 ms. These tasks now run one after another, between one and five at night. On the real server, measure during them too.

## One search at a time

899,958 search rows, best of four.

| Search | First page | Page 50 |
| --- | --- | --- |
| No filter, newest, cheapest | 5 to 7 ms | 6 to 7 ms |
| In a place | 6 ms | 30 ms |
| By kind of seller, best first | 7 ms | 19 ms |
| By kind of seller, newest | 60 ms | 490 ms |
| Lowest and highest price | 89 ms | 277 ms |
| Two common words | 232 ms | 316 ms |
| A city, a state on the map as a list | 66 and 194 ms | 70 and 204 ms |
| Map of a city, a state, the country | 18, 100 and 453 ms | |

The first search of a kind reads from the disk and took up to 2.8 s. Searches by words and between two prices were made faster after this. With 135,134 rows, page 50 of two common words went from 138 to 6 ms, and counting between two prices from 40 to 0.5 ms. They have not been measured again at full size.

## What the full database taught

- Never count or read all media, offers or places while somebody waits. Beginning an upload read the media of all accounts and failed after 10 s. It takes 20 ms now.
- A closed offer needs an index too. A property's history read all offers without one.
- Ask for the sound of a word only, not for the word and its sound. The database guessed twice as many rows and read the whole table.
- Tasks that read whole tables need their own time limit (120 s) and a place in a queue.

## Live connections

20,000 on one process in a Linux container, 50 events a second for a minute: 95% within 2.8 ms, 99% within 8 ms, at most 414 MB of memory, none closed. A real network was not part of it.

## Room for ten million

`node load/ten-million.ts` has the commands. Ten million properties under the mixed load were not run: that needs a server of its own.

- **Copies for reading.** With `READ_DATABASE_URL` set, public pages read from a copy. On one computer a change was there after 1.0 ms (95th). A copy more than 5 seconds behind is not read, and one that is away is replaced by the main database within the same request. Whoever changed something reads from the main database for 20 seconds. The website is told of a change only when the copies have it.
- **Tables by month.** The audit and the security log are split. Messages and notices are not: reading a chat went from 0.17 to 0.77 ms, because every part is searched, and the database could no longer refuse a message that is sent twice.
- **A search engine of its own** is not needed at a million. Measure again on the real server.

## The size of a page

A first visit on a phone without an account, in thousands of bytes of JavaScript after gzip:

| Home | Search | Property | Legal text | Sign in | List a property |
| --- | --- | --- | --- | --- | --- |
| 12.2 | 11.6 | 8.0 | 6.9 | 94.2 | 114.6 |

React is about 65 of that and loads only where something needs it: a form, a part that somebody touches, or a person who is signed in. `apps/web/e2e/page-size.spec.ts` fails when a page grows past its limit.

- `apps/web/src/wanted.ts` is the way a part waits (`client:wanted`). It loads at the first sign of use, and `src/early.ts` does the first tap again once it runs.
- Parts that only show something have no React: `src/home.ts`, `src/search.ts` and `src/property.ts`.
- Our own lists, calendars, tips and video controls (`apps/web/src/own`) load when somebody reaches for one. Only the part that listens, about 1.5, is on every page.
- The sections far down the home page are laid out when somebody comes near them (`content-visibility`). On a phone slowed four times that took the layout from 0.8 to 0.45 seconds, and from 2.7 to 1.5 in Hindi.
- The next page is fetched early by rules the browser reads from `/next-page.json`: a property, place, project, guide or legal text when the pointer rests on its link, a search only when its link is pressed. With the pointer resting for half a second the next page was there 87 ms after the click, against 185 ms.
- A whole property page is kept for ten seconds (`apps/web/lib/kept-pages.ts`), so one that many people open at once is made once. With 24 readers of 200 pages the server gave 42 pages a second without it and 341 to 404 with it. A change of the property removes its page at once. The page holds nothing about the reader. `PAGE_KEEP_SECONDS=0` or the switch `publicPages` turns it off.

## Tried and refused

| Trial | Result | Condition |
| --- | --- | --- |
| Preact in place of React | Sign-in 38.6 and listing 50.4 thousand bytes, but account pages stopped answering | Every browser test passes |
| Reads by key with a prepared plan | 357 reads a second against 346, search no faster | 5% more |
| Messages split by month | Reading a chat four times slower | No slower |

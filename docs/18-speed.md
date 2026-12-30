# Speed

What was measured on a full database, and what was not. The scripts and how to run them are in [load](../load/README.md).

**The proof is not complete.** Everything below ran on one laptop on 25 and 26 December 2026: database, one API process, one worker and the visitors together, with nothing between them. A server like the real one, the hour at twice the peak, and the sudden jump are still to be done on staging.

## The database

1,000,000 properties, 2,999,665 offers, 3,752,637 messages, 899,958 search rows, 9 GB. The messages stay below the five million of the target. The script now makes more chats, and has not been run at full size since.

## Mixed use

30 visits a second for 60 seconds, on 26 December: 70% reading, 25% searching, 4% chatting, 1% uploading. 3,272 requests, none refused or failed. Times in milliseconds.

| Request | 50th | 95th | Target | |
| --- | --- | --- | --- | --- |
| Property | 22 | 38 | 300 | met |
| Place | 7 | 18 | 300 | met |
| Home | 10 | 19 | 300 | met; the first visits after a start took up to 2.5 s |
| Chat: list, read, send | 5 to 16 | 8 to 35 | 300 | met |
| Upload: begin, send, complete | 11 to 26 | 15 to 38 | 300 | met, 11 uploads |
| Search in a place | 26 | 84 | 500 | met |
| Search in the country | 14 | 107 | 500 | met |
| Map | 12 | 203 | 500 | met |
| Search by words | 71 | 120 | 500 | met |
| New photo processed | 3,030 | 4,043 | 120,000 | met, without the wait for a person |

Searches alone, 20 visits a second for 60 seconds, met their target too: the slowest kind, the map, took 186 ms (95th).

**The same run just before missed three targets**: property 395 ms, list of chats 455 ms, home 313 ms (95th). In that minute the worker counted the figures of the month (48 s) and the trust report (16 s) on the same laptop. No search missed its target. On a real server, measure during these two tasks as well.

Since then the six tasks that read whole tables run one after another, also with several workers. Old and new were compared with a quarter of the market (225,104 search rows), 30 visits a second for 40 seconds, twice each, with all six tasks due. Every request met its target in all four runs and none failed, and the times of old and new do not differ: property 23 to 25 ms, home 11 to 14 ms, map 83 to 85 ms (95th). So a quarter is too small to show what this saves. It has to be seen with the full market on staging.

## One search at a time

The best of four, first page. Most kinds take 5 to 85 ms.

| Search | Time |
| --- | --- |
| Highest price first with a highest price, lowest first with a lowest | 136 to 159 ms |
| All of a state on the map as a list | 181 ms |
| Map of a city, a state, the country | 15, 82 and 344 ms |
| By kind of seller, best first | 464 ms, and 1,133 ms for page 50 |

Measured again after the new filters (025) with all 899,958 rows prepared anew, the best of four, on the laptop alone:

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

The very first search of a kind reads from the disk and took up to 2.8 s; counting the matches between two prices took 0.3 s, and 5 s the first time.

## What the full database showed

| Found | Before | After |
| --- | --- | --- |
| Beginning an upload read the media of all accounts and ran into the time limit | every upload failed after 10 s | 20 ms |
| A place page counted its offers one by one | 1,302 ms (95th) | 24 ms |
| The home page counted all places while people waited | 1,492 ms (95th) | 17 ms |
| A property's history read all offers, because closed ones had no index | 130 ms on a fiftieth of the data | 6 ms on all of it |
| A search by seller sorted every row that matched in part | 1,784 ms | 464 ms |
| The map of a city read whole rows | 257 ms | 15 ms |
| The task that follows the opening of states read all offers every minute and ran into the time limit | 76 s | 0.2 s, and 2 s with a closed state of 200,000 properties |
| A search with a highest price read every property with several sellers | 643 ms (95th, in the country) | 115 ms |
| A search for a plot with bedrooms read a whole order to find nothing | 506 ms | less than 1 ms |
| Prices, trust report and signals ran into the limit of 10 s and never ended | failed | 10 to 19 s each, with a limit of 120 s |
| What a partner was last told about a listing was looked for among all events, with 150,000 of them | 3.9 s for 250 changed listings | 39 ms for 5,000 |

Of 672 kinds of search in the whole country, each asked once, 74 took more than 500 ms before and 11 after. Those 11 have a highest price and were slow only while they read from the disk; their second page took 50 to 350 ms.

## Searches by words and between two prices, measured again

On 26 December 2026 with 150,000 properties (135,134 search rows), not the full million, on a laptop that was busy with other work. The times are therefore provisional; the parts read, of 8 kB each, are not. One search at a time, everything already in memory.

| Search | Before | After |
| --- | --- | --- |
| Two common words, page 50 | 138 ms, 83,396 parts | 6 ms, 1,946 parts |
| The same, newest first | 247 ms, 83,113 parts | 8 ms, 2,365 parts |
| Counting two common words with a highest price | 173 ms, 16,867 parts | 10 ms, 1,066 parts |
| Two words that no property has together, by kind of seller | 96 ms, 59,574 parts | 2 ms, 20 parts |
| Counting between two prices | 40 ms, 36,181 parts | 0.5 ms, 15 parts |
| The list of site maps | 1,839 ms | 904 ms |

The database guessed twice as many rows for each word as there are, because it was asked for the word and for its sound. It then read the whole table or walked a whole order. Now only the sound is asked, which finds the same rows. Old and new gave the same count and the same page, in the same order, for every one of 460 random searches.

## First limits, still open

1. The search for linked accounts ran into its limit of 10 s, also with a quarter of the market. Now a text that 50 or more sellers use links nobody, and it takes 2.4 s there. Not yet run at full size.
2. Far pages of a search by seller, newest first: 490 ms for page 50. The best-first order is prepared now.
3. Building all search rows took 16 minutes, about 900 a second. It runs once a day in the background.
4. Live connections, tried again on 30 December 2026 in a Linux container on the same laptop, with 50 events a second for a minute: 20,000 on one process, 95% of events within 2.8 ms, 99% within 8 ms, at most 414 MB of memory, none closed. With 2,000 it was 2.7 ms. A real network was not part of it.

## Room for ten million

Tried on the same laptop with `node load/ten-million.ts`. Ten million properties under the mixed load were not run: that needs a server of its own, and the commands for it are at the top of the script.

**Copies for reading.** With `READ_DATABASE_URL` set, public pages read from a copy that follows the main database. On one computer a change was on the copy after 0.6 ms (95th: 1.0 ms); between two servers the network comes on top. A copy more than 5 seconds behind is not read, and one that is away is replaced by the main database within the same request. Whoever changed something reads from the main database for 20 seconds. The website is told of a change only when the copies have it, so it does not keep an old page.

**Tables by month.** The audit and the security log are split by month: they only grow, are asked by time and are deleted by time. Parts are made two years ahead.

Messages and notices stay whole, because splitting them made things worse. Three million messages in 300,000 chats, over 24 months:

| | One table | Split by month |
| --- | --- | --- |
| Read a chat, 50th and 95th | 0.17 and 0.34 ms | 0.77 and 1.07 ms |
| Send a message, 50th and 95th | 0.24 and 0.45 ms | 0.19 and 0.36 ms |

A chat can be in any month, so every part is searched. The database could then also no longer refuse a message or a notice that is sent twice, because such a rule must hold within one part.

**Reads by key with a prepared plan** were tried on 30 December 2026 on the million properties and refused: 357 reads a second against 346, with the turns of one kind further apart than that, and search no faster (170 against 171). The condition was 5% more.

**A search engine of its own.** Not now. With a million properties every kind of search met its target. Copies take load off the search but do not make one search faster, so this has to be measured again on the real server before the choice is made.

## The size of each page

On 26 December 2026 the website moved from Next.js 16 to Astro 7. Both were measured the same day with the demonstration data: a first visit in English on a phone, in thousands of bytes after gzip. The small script for early typing (`apps/web/src/early.ts`) came after this and adds less than one.

| Page | JavaScript before | JavaScript now | Less | HTML before | HTML now |
| --- | --- | --- | --- | --- | --- |
| Home | 156.4 | 88.7 | 43% | 14.7 | 10.6 |
| Search | 160.9 | 94.3 | 41% | 16.5 | 12.6 |
| Property | 165.8 | 101.0 | 39% | 10.5 | 10.4 |
| Kind in a place | 152.4 | 84.1 | 45% | 6.4 | 6.9 |
| Locality | 168.0 | 102.1 | 39% | 4.8 | 4.4 |
| Projects | 152.4 | 84.1 | 45% | 5.6 | 5.2 |
| One project | 152.4 | 84.1 | 45% | 5.3 | 4.9 |
| Commercial | 152.4 | 84.1 | 45% | 6.2 | 6.3 |
| Seller | 152.6 | 84.6 | 45% | 6.2 | 5.1 |
| Compare | 164.6 | 97.1 | 41% | 5.2 | 4.6 |
| Prices | 152.4 | 84.1 | 45% | 5.2 | 4.8 |
| Guides | 152.4 | 84.1 | 45% | 5.6 | 5.0 |
| Legal text | 152.4 | 84.1 | 45% | 7.5 | 6.5 |
| Trust report | 152.4 | 84.1 | 45% | 6.1 | 5.0 |
| RERA | 152.4 | 84.1 | 45% | 5.6 | 5.3 |
| Tools | 169.0 | 103.0 | 39% | 5.7 | 5.5 |
| List a property | 176.1 | 112.9 | 36% | 5.2 | 6.1 |
| Report a problem | 170.4 | 105.0 | 38% | 4.9 | 4.8 |
| Appeal | 170.4 | 105.0 | 38% | 4.1 | 4.0 |
| Expert request | 165.4 | 98.2 | 41% | 4.1 | 4.0 |
| Sign in | 166.3 | 99.3 | 40% | 4.3 | 4.3 |
| Shared visit | 152.4 | 84.1 | 45% | 4.1 | 4.0 |
| Stop a change | 165.1 | 97.8 | 41% | 4.2 | 4.1 |
| Not found | 149.5 | 79.7 | 47% | 2.7 | 3.2 |
| Account, notices | 179.0 | 106.6 | 40% | 4.4 | 6.9 |
| Account, messages | 179.2 | 106.7 | 40% | 4.6 | 7.1 |
| Account, settings | 189.3 | 116.8 | 38% | 4.4 | 6.8 |
| Staff | 225.1 | 145.8 | 35% | 4.1 | 4.5 |

With a processor slowed four times, pages blocked the reader for 233 ms (property) and 88 ms (search) before, and for 0 ms now. The largest part of the page appears as soon as before. With 20 visitors at once the server answers 112 property pages and 100 searches a second, before 101 and 69. This needs `NODE_ENV=production`, which `start.mjs` sets.

The table above is from before the change below. On 30 December 2026 the header became plain HTML with a small script, and the parts of public pages start only when somebody is about to use them. A first visit on a phone, without an account, in thousands of bytes after gzip:

| Page | JavaScript before | JavaScript now |
| --- | --- | --- |
| Home | 89.2 | 7.5 |
| Search | 97.8 | 4.7 |
| Property | 101.6 | 4.5 |
| Legal text | 84.6 | 3.6 |
| Sign in | 100.8 | 96.7 |
| List a property | 113.6 | 108.6 |

React alone is about 65 and now loads only where something needs it: a form, a part that somebody touches, or a person who is signed in. `apps/web/e2e/page-size.spec.ts` fails when a page grows past its limit.

- `apps/web/src/wanted.ts` is the way a part waits (`client:wanted`). It loads at the first sign of use, such as a pointer above it, and `src/early.ts` does the first tap again once it runs. A part that would look different at once, for example because somebody is signed in, starts at once.
- Parts that only show something have no React: `src/home.ts`, `src/search.ts` and `src/property.ts`.
- The next page is fetched early by rules the browser reads from `/next-page.json`: a property, place, project, guide or legal text when the pointer rests on its link, a search only when its link is pressed. With the pointer resting on a link for half a second, the next page was there 87 ms after the click, against 185 ms with a click at once (8 tries each, on this computer). Browsers without such rules work as before. How many more requests this makes is not known before there are real visitors.
- A whole property page is kept for ten seconds, so one that many people open at once is made once (`apps/web/lib/kept-pages.ts`). With a million properties and 24 readers of 200 pages the server gave 42 pages a second before, 341 to 404 with ten seconds, and 667 with thirty. Ten was taken, because adverts and similar properties on the page change without a word to the website. A change of the property itself removes its page at once. The page holds nothing about the reader: what is saved and who is signed in is asked by the browser. `PAGE_KEEP_SECONDS=0` or the switch `publicPages` turns it off.
- Preact in place of React was tried the same day and refused. Sign-in went from 96.7 to 38.6 and listing from 108.6 to 50.4, but account pages stopped answering in the browser tests. The condition was that every browser test passes.

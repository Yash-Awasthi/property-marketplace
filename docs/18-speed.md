# Speed

What was measured on a full database, and what was not. The targets are in section 3.8 of the [master plan](../master-plan.md). The scripts and how to run them are in [load](../load/README.md).

**The proof is not complete.** Everything below ran on one laptop on 25 December 2026: database, one API process, one worker and the visitors together, with nothing between them. A server like the real one, the hour at twice the peak, the sudden jump and 20,000 live connections are still to be done on staging.

## The database

1,000,000 properties, 2,999,665 offers, 3,752,637 messages, 899,958 search rows, 9 GB. The messages stay below the five million of the target. The script now makes more chats, and has not been run at full size since.

## Mixed use

30 visits a second for 50 seconds: 70% reading, 25% searching, 4% chatting, 1% uploading. 2,732 requests, none refused or failed. Times in milliseconds.

| Request | 50th | 95th | Target | |
| --- | --- | --- | --- | --- |
| Property | 20 | 49 | 300 | met |
| Place | 10 | 24 | 300 | met |
| Home | 13 | 17 | 300 | met, in a run of reading only (20 visits a second, 75 seconds) |
| Chat: list, read, send | 5 to 20 | 11 to 36 | 300 | met |
| Upload: begin, send, complete | 10 to 20 | 22 to 88 | 300 | met, 14 uploads |
| Search in a place | 32 | 75 | 500 | met |
| Search in the country | 22 | 363 | 500 | met |
| Map | 9 | 380 | 500 | met |
| Search by words | 84 | 517 | 500 | **missed** |
| New photo processed | 1,019 | 2,022 | 120,000 | met, without the wait for a person |

## One search at a time

The best of four, first page. Most kinds take 5 to 85 ms.

| Search | Time |
| --- | --- |
| Highest price first with a highest price, lowest first with a lowest | 136 to 159 ms |
| All of a state on the map as a list | 181 ms |
| Map of a city, a state, the country | 15, 82 and 344 ms |
| By kind of seller, best first | 464 ms, and 1,133 ms for page 50 |

## What the full database showed

| Found | Before | After |
| --- | --- | --- |
| Beginning an upload read the media of all accounts and ran into the time limit | every upload failed after 10 s | 20 ms |
| A place page counted its offers one by one | 1,302 ms (95th) | 24 ms |
| The home page counted all places while people waited | 1,492 ms (95th) | 17 ms |
| A property's history read all offers, because closed ones had no index | 130 ms on a fiftieth of the data | 6 ms on all of it |
| A search by seller sorted every row that matched in part | 1,784 ms | 464 ms |
| The map of a city read whole rows | 257 ms | 15 ms |

## First limits, still open

1. Search by two or more common words: counting the matches reads many rows (up to 3.9 s once). The matches were counted twice for each search and are now counted once: 91 ms instead of 251 ms for one search at a time. The mixed run was not repeated since.
2. Far pages of a search by seller. They need an order of their own for each kind of seller in the prepared rows.
3. Building all search rows took 16 minutes, about 900 a second. It runs once a day in the background.
4. Live connections: 2,000 on one process, 95% of events within 2.2 ms. 20,000 were not tried.

# Load

Scripts that show whether the service keeps its targets when it is full. They need nothing but Node.js and the installed packages. The targets are in the [architecture](../docs/engineering/architecture.md#speed).

| Script | What it does |
| --- | --- |
| `million.ts` | Fills an empty database with a million properties, three million offers and five million messages |
| `run.ts` | Mixed use at a chosen rate, with the times of each request against the targets |
| `public.ts`, `search.ts`, `chat.ts`, `upload.ts` | What one visit does. `run.ts` mixes them |
| `live.ts` | Thousands of live connections to one server process |
| `show.ts` | Opens a filled database with the website, to look at. To show the site to people use `pnpm demo` |

## On one computer

```sh
node load/million.ts local market 1       # about 25 minutes and 20 GB. 0.05 makes a twentieth
node load/run.ts local market rate=50 seconds=60
node load/run.ts local market rate=20 seconds=60 mix=search:1
node load/live.ts 2000 50 20
```

To look at a filled database: `pnpm build`, then `node load/show.ts market`. It runs without the worker, which would hide listings that nobody confirmed for two weeks.

`run.ts local` starts the database, one server and one worker from the folder. Everything runs on the same processor, so the numbers are worse than on separate servers, and they prove nothing about a network.

## On staging

Never against production: the scripts sign in with sessions that they made and write chats and photos.

1. Make an empty database with the migrations, then `node load/million.ts <owner address> people.json 1`. It refuses a database that has accounts.
2. Let the worker build the search rows once, or wait for `search-compare` in `system_run` to say `complete`.
3. Run from at least two other computers, because one address may ask only so much:

   ```sh
   node load/run.ts https://staging.example.in people.json web=https://staging.example.in rate=200 seconds=3600
   node load/run.ts https://staging.example.in people.json rate=100 seconds=300 jump=10
   ```

   The first is one hour at twice the expected peak, the second a sudden jump. A small one each night: `rate=20 seconds=120`.
4. Read the slowest queries from `pg_stat_statements`, and processor, memory and connections of each server.
5. Delete `people.json` and the database afterwards.

The end code is 1 when a target was missed or more than one request in a thousand failed.

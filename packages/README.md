# Packages

MekStation is one app in four parts. Each part may import only the parts listed for it.

| Folder                        | Holds                                                                                           | May import   |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | ------------ |
| [`engine/src`](./engine/src/) | Rules, unit construction, Battle Value, the battle engine, the simulator, AI and shared types   | nothing here |
| [`play/src`](./play/src/)     | Sessions, campaigns, encounters, replays and the event history                                  | engine       |
| [`server/src`](./server/src/) | Online matches, SQLite storage, permissions and the bodies of the API routes                    | engine, play |
| [`../src`](../src/)           | The web app: pages, components, stores and hooks. API routes in `src/pages/api` count as server | engine, play |

## Imports

- Use `@/…` between packages and for anything not close by. It looks in `src`, then engine, play and server; the list is `paths` in [`tsconfig.json`](../tsconfig.json). Give a file a path that no other part already uses.
- `npm run qc:boundaries` checks the table above. The engine, play and server are finished: they break no rule and may never get an exception. [`exceptions.json`](../scripts/qc/boundaries/exceptions.json) holds the last one, the miniature workshop page of the web app, which reads server data while it loads. Never add one.
- `npm run test:engine`, `test:play`, `test:server` and `test:web` each run one part's tests. See [`docs/ci/tests.md`](../docs/ci/tests.md).
- The packages have no version, install or build step of their own. The app is built as a whole.

## The server on its own

`npm run start:server` serves every route in `src/pages/api` and the multiplayer WebSocket from `server/src`, without Next, React or any page. It listens where the app does (127.0.0.1:3600, or `PORT`), keeps the app's refusals, and stores in `./data` unless `DATABASE_PATH` and `MULTIPLAYER_DB_PATH` say otherwise.

- `server.js` and this server both run on [`multiplayerHttpServer.js`](./server/src/lib/server/multiplayerHttpServer.js). Change the address, same-host, credential or socket rules only there.
- A route file is written for Next and served by both. [`nextApiAdapter.ts`](./server/src/lib/server/nextApiAdapter.ts) gives handlers `query`, `body`, `cookies`, `status` and `json`; anything else throws there.
- `node scripts/server/compare-servers.mjs` compares it with a built app, request by request.

## Where new code goes

Put it in the lowest part that can hold it. A rule or a type that a battle needs goes in the engine, even if only one screen shows it today. When a lower part needs something from a higher one, the caller passes it in.

Inside the web app, screens go in one of three folders:

- `src/pages`: the routes. A page reads its address and puts the parts together.
- `src/pages-modules/<route>`: what belongs to one page or one group of pages, such as its sections, loading and launch steps.
- `src/components/<subject>`: pieces named for what they show, which any page can use. They never import from `src/pages` or `src/pages-modules`. When a component needs something from there, that thing moves here, or to `src/lib` if it draws nothing.

Rules that the code alone cannot explain are in `RULES.md` files beside that code.

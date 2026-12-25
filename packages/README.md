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
- `npm run qc:boundaries` checks the table above. The engine, play and server are finished: they break no rule and may never get an exception. [`exceptions.json`](../scripts/qc/boundaries/exceptions.json) holds the last one, the miniature workshop page of the web app, which reads server data while it loads. Never add one. Their tests are checked too (`testsChecked` in [`packages.json`](../scripts/qc/boundaries/packages.json)): a test belongs in the highest package it imports, and never gets an exception.
- `npm run test:engine`, `test:play`, `test:server` and `test:web` each run one part's tests: name a section, or add `-- --all`. See [`docs/ci/tests.md`](../docs/ci/tests.md).
- The packages have no version, install or build step of their own. The app is built as a whole.

## Folders

A subject keeps one folder name in every package: `lib/campaign` in play holds what needs no database, `lib/campaign` in the server holds the rest. `lib` holds the subjects of the game, `services` holds what loads, stores or converts things such as units, forces and pilots.

| Package | Folder                   | Holds                                                                                                |
| ------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| engine  | `types`, `constants`     | Shared types and tables                                                                              |
| engine  | `utils/gameplay`         | The rules of battle                                                                                  |
| engine  | `utils/construction`     | The rules of building a unit, weight and Battle Value                                                |
| engine  | `utils` (the rest)       | Small helpers, and the colours and symbols the screens show                                          |
| engine  | `engine`                 | The running battle                                                                                   |
| engine  | `simulation`             | The computer player and automatic battles                                                            |
| engine  | `lib/battle-session`     | What prepares a battle, what a player sees of it, and how it ended                                   |
| engine  | `lib` (the rest)         | Campaign basics, money, pilot abilities, fog of war, the event record and the replay list            |
| engine  | `services`               | Units and equipment: catalog, loading, validation, file formats, record sheet data and random forces |
| engine  | `unit-editor`            | The unit being edited: its state, drafts and save state, without any store                           |
| engine  | `testing`, `test-utils`  | Ready-made battle maps for tests and the test page, and helpers for tests                            |
| play    | `lib`                    | Campaigns, online matches, corrections by the game master, the star map and event history            |
| play    | `lib/multiplayer/server` | The match host. It needs no database, so it is here and not in the server                            |
| play    | `services`               | Encounters, forces, pilots, saved units and the vault, up to the point where a database is needed    |
| server  | `api-routes`             | The bodies of the API routes; the route files are in `src/pages/api`                                 |
| server  | `lib`                    | The subjects of play, stored and shared: campaigns, matches, history, saved replays and test reports |
| server  | `lib/server`, `lib/api`  | The HTTP server itself, and who may call it                                                          |
| server  | `services`               | SQLite storage, and the check that a converted unit equals its source file                           |

## The server on its own

`npm run start:server` serves every route in `src/pages/api` and the multiplayer WebSocket from `server/src`, without Next, React or any page. It listens where the app does (127.0.0.1:3600, or `PORT`), keeps the app's refusals, and stores in `./data` unless `DATABASE_PATH` and `MULTIPLAYER_DB_PATH` say otherwise. Replays go to `simulation-reports` under `REPLAY_LIBRARY_ROOT`, or under the working folder when it is not set.

- `server.js` and this server both run on [`multiplayerHttpServer.js`](./server/src/lib/server/multiplayerHttpServer.js). Change the address, same-host, credential or socket rules only there.
- A route file is written for Next and served by both. [`nextApiAdapter.ts`](./server/src/lib/server/nextApiAdapter.ts) gives handlers `query`, `body`, `cookies`, `status` and `json`; anything else throws there.
- `node scripts/server/compare-servers.mjs` compares it with a built app, request by request.

## Where new code goes

Put it in the lowest part that can hold it. A rule or a type that a battle needs goes in the engine, even if only one screen shows it today. When a lower part needs something from a higher one, the caller passes it in.

Inside the web app, screens go in one of three folders:

- `src/pages`: the routes. A page reads its address and puts the parts together.
- `src/pages-modules/<route>`: what belongs to one page or one group of pages, such as its sections, loading and launch steps.
- `src/components/<subject>`: pieces named for what they show, which any page can use. They never import from `src/pages` or `src/pages-modules`. When a component needs something from there, that thing moves here, or to `src/lib` if it draws nothing.

- **A new printed sheet** gets its own folder under [`src/services/printing`](../src/services/printing/) for its data type, filling, layout and PDF export. Its rules and totals come from the engine and its campaign or match facts from play; the sheet does no rule maths. Commit a template we draw ourselves in a new folder such as `public/sheet-templates`, not in `public/record-sheets`, which holds the files fetched from MegaMek.
- **A 3D model** is never committed here. It ships in a pack release of the models' own repository; a change here raises the pin in [`config/miniature-packs.json`](../config/miniature-packs.json) and updates the manifests.

Rules that the code alone cannot explain are in `RULES.md` files beside that code.

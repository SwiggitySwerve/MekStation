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
- `npm run qc:boundaries` checks the table above. The engine, play and server are finished: they break no rule and may never get an exception. [`exceptions.json`](../scripts/qc/boundaries/exceptions.json) holds the last two, both pages of the web app that read server data while they load. Never add one.
- `npm run test:engine`, `test:play`, `test:server` and `test:web` each run one part's tests. See [`docs/ci/tests.md`](../docs/ci/tests.md).
- The packages have no version, install or build step of their own. The app is built as a whole.

## Where new code goes

Put it in the lowest part that can hold it. A rule or a type that a battle needs goes in the engine, even if only one screen shows it today. When a lower part needs something from a higher one, the caller passes it in.

Rules that the code alone cannot explain are in `RULES.md` files beside that code.

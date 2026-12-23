# Scripts

Tools for building, checking and releasing MekStation. None of them is part of the app. The rules for changing them are in [`AGENTS.md`](./AGENTS.md).

Run a script from the repository root. Most have a command in [`package.json`](../package.json); use that when there is one. Otherwise run a `.mjs` or `.js` file with `node <file>` and a `.ts` file with `npx tsx <file>`.

## Units and equipment

| Folder               | What it does                                                                                                | Commands                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `unit-conversion/`   | Turns MegaMek unit files into the catalog in `public/data/units`                                            | `units:convert`, `units:validate`                                         |
| `unit-sources/`      | Records where each unit came from                                                                           | `units:provenance`, `units:inventory`, `units:reference-policy`           |
| `equipment-catalog/` | Builds the equipment files from MegaMek and checks them against it                                          | `node scripts/equipment-catalog/generate.mjs`                             |
| `schema/`            | Generates the types in `packages/engine/src/types/contracts/generated` and the unit examples in `docs/data` | `schema:gen`, `schema:gen-check`                                          |
| `mm-data/`           | Fetches and checks MegaMek's record sheets and other files                                                  | `fetch:assets`, `validate:assets`, `audit:megamek-boards`                 |
| `validate-units/`    | Compares Battle Value and unit data with MegaMek's published numbers                                        | `validate:bv`, `validate:vehicle` and the other `validate:` unit commands |
| `unit-parity/`       | Compares our construction and Battle Value with MegaMek's, unit by unit                                     | [`unit-bv-parity.md`](./unit-parity/unit-bv-parity.md)                    |
| `runtime-parity/`    | The same comparison on the units the app has loaded, saved and opened again                                 | [`shared/README.md`](./runtime-parity/shared/README.md)                   |
| `java-reference/`    | Exports the reference numbers from MegaMek itself; needs Java                                               | [`README.md`](./java-reference/README.md)                                 |
| `data-migration/`    | `megamek-bv-cache.json`, MegaMek's Battle Values. The app reads it from this path                           |                                                                           |

## Battles and campaigns

| Folder              | What it does                                                                      | Commands                                |
| ------------------- | --------------------------------------------------------------------------------- | --------------------------------------- |
| `simulation/`       | Plays many battles without a screen; set-ups are in `configs/`                    | `simulate`                              |
| `perf/`             | Times the battle engine                                                           | `perf:engine`                           |
| `campaign-cutover/` | Rehearses moving saved campaigns to the new format, on copies                     | `cutover:rehearse`                      |
| `verification/`     | Optional models of reconnecting, saving and shared orders; nothing else runs them | [`README.md`](./verification/README.md) |

## Building and running the app

| Folder            | What it does                                                            | Commands                                        |
| ----------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| `next/`           | Starts the development server and builds the app                        | `dev`, `build`                                  |
| `server/`         | Builds the server without the web app; checks online play on a real one | `start:server`, `validate:multiplayer:*-socket` |
| `desktop-update/` | Checks on Windows that an update keeps the player's data                | `desktop-update-windows.yml` runs it            |
| `miniatures/`     | Builds and fetches the 3D models                                        | [`README.md`](./miniatures/README.md)           |

## Tests and checks

| Folder         | What it does                                                                    | Commands                           |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------------- |
| `ci/`          | Decides what GitHub runs for a change, and runs it                              | `check:static`                     |
| `qc/`          | Checks on the code: package borders, one owner per rule, repeatable battles     | `verify:qc` and the `qc:` commands |
| `jest/`        | Runs unit tests by package and remembers results                                | `test:*`                           |
| `playwright/`  | Runs browser tests and divides them between machines                            | `test:e2e`                         |
| `e2e/`         | Prepares data and servers for browser tests                                     |                                    |
| `maintenance/` | Finds clean-up work; draws the app icons                                        | `maintain:scan`                    |
| `lib/`         | Code that several of these folders and the commit hook share                    |                                    |
| `__tests__/`   | Tests of the build, checks and workflows. Other tests sit beside what they test |                                    |

A new script goes in the folder for its purpose, not in `scripts/` itself. Delete a one-off tool once its work is merged.

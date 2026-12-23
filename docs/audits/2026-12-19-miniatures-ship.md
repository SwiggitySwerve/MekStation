# Battle miniatures and weapon mounts · ship audit

19 December 2026 · Branch `feat/battle-miniatures`, based on `e200e8a2ae`

@spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
@spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
@spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
@spec openspec/changes/roll-out-prepared-weapon-mounts/specs/tactical-map-interface/spec.md

This audit describes one pull request: the in-game miniatures work. It is written for a reader who has not seen the working notes. Every count below comes from the two manifests or the recipes in this branch unless it says otherwise.

Two terms used throughout:

- A **gallery appearance** is an artist's 3D model, converted for the game, that stands for one or more stock BattleMech designs on the same body.
- A **prepared weapon mount** (or just **mount**) is a copy of a gallery appearance whose weapons were rebuilt to match one exact stock design. It is a complete model; nothing is assembled while the game runs.

## What this pull request adds

- **The gallery.** 610 gallery appearances over 173 bodies, standing for 1,112 stock designs. 514 appearances carry the maker's own design code. Each appearance has a board model, a finer studio model and a thumbnail. The list is [`public/miniatures/manifest.json`](../../public/miniatures/manifest.json).
- **42 prepared weapon mounts** on three bodies: Panther 19, Wasp 21 and Catapult 2. The list is [`public/miniature-mounts/manifest.json`](../../public/miniature-mounts/manifest.json).
- **The Miniature Workshop** at `/gameplay/miniatures` ([page](../../src/pages-modules/gameplay/MiniatureWorkshopPage.tsx)). Players browse every body, compare a gallery appearance with the original kit, inspect fitted equipment, and browse mounts under the **Weapon mounts** filter. Choosing a mount card previews it. **Use in Battle** applies it to that one design on this device.
- **Miniatures on the battle map.** Tabletop and Orbit draw the gallery appearance or a mount for a unit the viewer is allowed to see in detail. Hidden and last-known contacts never get one ([request boundary](../../src/components/gameplay/battleMiniatures/requests.ts)).
- **The device switch, Show Fitted Weapon Mounts.** Off by default. When on, Automatic uses an approved mount where one exists. An explicit choice for one design always wins ([switch](../../src/components/gameplay/miniatureAssets/MountSwitch.tsx)).
- **A live miniature in the unit editor** that follows unsaved changes ([inspector](../../src/components/customizer/miniature/MiniatureInspector.tsx)).
- **A new lying pose.** A fallen miniature now rests on a stable face of its own shape instead of balancing on its lowest point ([prone rest](../../src/components/gameplay/tabletop/proneRest.ts)). This changes how every fallen model looks.
- **The builder scripts** under [`scripts/miniatures/`](../../scripts/miniatures/README.md): the gallery converter, the mount builder and the pack verifier.
- **The fetch command**, `npm run miniatures:fetch`, because the model files no longer live in git (see [Model files outside git](#model-files-outside-git)).

Nothing here changes combat data, rules, saves, replays or the multiplayer protocol. A miniature only changes how a unit looks.

## State per body and design

### Mounted bodies

| Body (base appearance)          | Stock designs on the body | Mounted | State of the rest                                                                                                    |
| ------------------------------- | ------------------------: | ------: | -------------------------------------------------------------------------------------------------------------------- |
| Panther (`panther-alley-cat-1`) |                        19 |      19 | All installed.                                                                                                       |
| Wasp (`wasp-wsp-1l`)            |                        21 |      21 | All installed. WSP-3S carries a TAG that its mount does not draw (see [What is not done](#what-is-not-done)).        |
| Catapult (`catapult-cplt-c1`)   |                        19 |       2 | 12 designs have a gallery appearance carrying their own design code. 5 have neither: C1b, C5, C5A, K2 Kasigi and K6. |

The 42 installed mounts, by stock design, with the name the game shows after "Weapon mount ·":

| Body     | Design                      | Name shown                                                                           |
| -------- | --------------------------- | ------------------------------------------------------------------------------------ |
| Panther  | PNT-9R                      | Forearm PPC                                                                          |
| Panther  | PNT-8Z                      | Forearm large laser                                                                  |
| Panther  | PNT-10K                     | Forearm ER PPC                                                                       |
| Panther  | PNT-9ALAG, PNT-10KA, PNT-CA | Forearm PPC                                                                          |
| Panther  | PNT-10ALAG, PNT-C           | Forearm ER PPC                                                                       |
| Panther  | PNT-9RH, PNT-CM             | Forearm PPC, no torso launcher                                                       |
| Panther  | PNT-10K2                    | Forearm ER PPC, two center torso SRM 4s                                              |
| Panther  | PNT-12KC                    | Forearm ER PPC, center torso medium laser                                            |
| Panther  | PNT-14R                     | Forearm ER PPC, center torso Streak SRM 4                                            |
| Panther  | PNT-16K                     | Forearm ER PPC, two center torso Streak SRM 4s                                       |
| Panther  | PNT-12A                     | Forearm ER large laser, center torso Streak SRM 4 and medium pulse laser             |
| Panther  | PNT-12K                     | Forearm ER PPC, left torso MRM 10                                                    |
| Panther  | PNT-12K2                    | Forearm ER PPC, center torso MRM 10                                                  |
| Panther  | PNT-13K                     | Forearm plasma rifle, left torso SRM 4                                               |
| Panther  | PNT-14S                     | Forearm snub-nose PPC, two left torso rocket launcher 15s                            |
| Wasp     | WSP-1                       | Medium laser arm                                                                     |
| Wasp     | WSP-3A                      | Medium pulse laser arm                                                               |
| Wasp     | WSP-3S                      | Twin ER medium lasers                                                                |
| Wasp     | WSP-1L                      | SRM 4 arm                                                                            |
| Wasp     | WSP-1D                      | Medium laser arm, two left torso small lasers, leg flamer                            |
| Wasp     | WSP-1K                      | Medium laser arm, left torso machine gun                                             |
| Wasp     | WSP-1S                      | Medium pulse laser arm, left torso flamer, two right torso small lasers              |
| Wasp     | WSP-1W                      | Two small lasers on the arm and in each side torso                                   |
| Wasp     | WSP-3W                      | Two small pulse lasers on the arm, two small lasers in the left torso and on the leg |
| Wasp     | WSP-3L, WSP-3P              | ER medium laser arm, right torso rocket launcher 10                                  |
| Wasp     | WSP-3K                      | Medium laser arm, right torso MRM 10                                                 |
| Wasp     | WSP-3M                      | Medium pulse laser arm, right torso SRM 2                                            |
| Wasp     | WSP-8T                      | Light PPC arm, right torso MML 3                                                     |
| Wasp     | WSP-7MAF                    | ER medium laser arm, left torso MML 5                                                |
| Wasp     | WSP-4W                      | ER medium laser arm, left torso ER medium laser, two leg small pulse lasers          |
| Wasp     | WSP-1A                      | Medium laser arm, leg SRM 2                                                          |
| Wasp     | Wasp C                      | ER large laser arm, leg one-shot Streak SRM 2                                        |
| Wasp     | WSP-1Y                      | Medium laser arm, leg medium laser                                                   |
| Wasp     | WSP-3X                      | Medium laser arm, two leg Thunderbolt 5s                                             |
| Wasp     | WSP-5A                      | ER medium laser arm, leg Streak SRM 2                                                |
| Catapult | CPLT-C1                     | LRM 15 pods                                                                          |
| Catapult | Jenny Butterbee             | Paired SRM 6 racks per arm                                                           |

The nine pilot mounts of 17 December are PNT-9R, PNT-8Z, PNT-10K, WSP-1, WSP-3A, WSP-3S, WSP-1L, CPLT-C1 and Jenny Butterbee. The three Panther pilots were rebuilt flush on 19 December. The display names of the 33 later mounts were chosen by the coordinator, not the owner; a name is not part of any model file.

### Drafted but not installed

The Catapult recipes in [`scripts/miniatures/mounts/bodies/`](../../scripts/miniatures/mounts/bodies/catapult-cplt-c1.json) hold four drafts with no approval: C5A and K6 on the C1 print, C5 on the C3 print and K2 Kasigi on the K3 print. Both reviewers approved them on 18 December, before the flush rule; they have not been checked against it. The owner did not name them when asking for the install. C1b has no draft.

### Not started

Every other gallery body: 170 of the 173. A design on those bodies shows its gallery appearance, which may carry another design's weapons where several designs share one body. The working inventory surveyed some of them; that analysis is not part of this branch, and its counts are not repeated here.

### Blocked

From the working inventory, not rechecked in this branch:

- **Unit records without a facing.** Some stock records list several same-named weapons in one location without saying which faces the rear. The signature then cannot resolve, so no mount can load for them (the gate refuses rather than guesses). The inventory names nine Centurion designs, Orion ON1-H and Mad Cat D. The fix is a facing value in each unit record, taken from the pinned MegaMek files.
- **Welded sculpts and two-part prints.** On many bodies the artist's weapon is part of one welded surface, and some prints come as separate leg and upper-body files. The builder cannot yet cut a weapon off a welded surface or join a two-part print.
- **Four-legged, three-legged and QuadVee bodies.** Mounts are for two-legged bodies only.

## How a mount is attached

A mount is built offline by the [mount builder](../../scripts/miniatures/mounts/build.ts) from one recipe per body. A recipe pins the artist's source print by hash and lists:

- **Seats:** named places on the body where a weapon may sit, each with a position, direction, scale and the moving part it follows (`upper` turns with the torso, `lower` stays with the legs).
- **Modules:** the weapon shapes the builder draws.
- **Assemblies:** for one stock design, which module sits in which seat and which of the artist's parts are removed.
- **Approvals:** the reviewed result, pinned by the stock design, its weapon roster hash and the hashes of the finished files.

The builder removes the artist's weapon from a copy of the print, places each module at its seat, merges the result and writes a complete board and studio model. The build fails if any placed piece is not connected to the body. A changed source, roster or module makes the approval stale, and the builder refuses to emit that mount until it is reviewed again.

The seats in use:

| Body     | Seat                        | What sits there                                                                          |
| -------- | --------------------------- | ---------------------------------------------------------------------------------------- |
| Panther  | `right-forearm`             | The arm gun, clamped flush on the side of the forearm, with the wrist and fist left free |
| Panther  | `right-forearm-turned`      | The large lasers, turned so they lie flatter                                             |
| Panther  | `centre-face`               | The center torso launcher or laser, in the recess under the hood                         |
| Panther  | `left-chest`                | Left torso pods                                                                          |
| Wasp     | `right-elbow`               | A replacement forearm carrying the arm weapons                                           |
| Wasp     | `right-chest`, `left-chest` | Torso weapons, sunk flush into the chest plates                                          |
| Wasp     | `left-shin`                 | Leg weapons, lying flat on the outer shin (lower group)                                  |
| Catapult | `left-pod`, `right-pod`     | A new launcher face plate on each arm pod; hinges and lids kept                          |

In battle a mount loads only when the viewer's disclosed weapon rows match the approved roster exactly: the same weapon IDs, names, locations, facings and counts, in any order. A row without a facing takes it from the design's stock record. Anything else draws what Automatic would draw ([signature](../../src/components/gameplay/battleMiniatures/mountTrialRoster.ts), [loader](../../src/components/gameplay/battleMiniatures/loadBattleParts.ts)).

### Orientation rules the owner settled

- Every weapon sits as flush against the body as it can, and an oblong weapon is turned so it juts out as little as possible.
- A leg launcher lies flat on the leg, its tubes growing in columns and rows by size.
- Small leg weapons stay flush and at their set size, even where that makes them hard to see at play size.
- The Panther's forearm gun goes on the side of the forearm, not on top.

The owner's words are in [The owner's decisions](#the-owners-decisions). How far the leg ruling reaches was read by the coordinator: the reviewers approved WSP-1A and WSP-3W, whose shin weapons show only as a small mark at play size, on the strength of it.

## Model files outside git

On 19 December the owner decided that the model files leave git. The design, specified in [`roll-out-prepared-weapon-mounts`](../../openspec/changes/roll-out-prepared-weapon-mounts/design.md):

- **Git keeps the two manifests.** They are the authority: each names every model file with its SHA-256 and size. The GLB and WebP files are git-ignored (the rules are at the end of `.gitignore`).
- **The files are delivered as release `pack-1` of the public repository `SwiggitySwerve/MekStation-miniatures`.** The release was published on 19 December and holds 177 bundles, one per gallery body (173), one per mount base body (3) and one for all thumbnails, plus an `index.json` listing each bundle and each file in it with size and hash.
- **[`config/miniature-packs.json`](../../config/miniature-packs.json) pins** the repository, the tag, the download address and the hash and size of `index.json`. It is the one place those facts live. The pin recorded the published index: 411,901 bytes, SHA-256 `cc01abf81ed89d66fbc2dae39951f2d7974007e0a0a8893129c12c9a7dc2fb53`.
- **Since #3658 the pin names release `pack-2`**, which holds the same 1,956 files in Brotli-compressed bundles: 803,690,448 bytes to download instead of 1,727,713,082. Its index is 417,840 bytes, SHA-256 `beffd414195a9c6b65d90e2673602036a36ac546bf720e46204e11ea2a511e10`. `decodeBundle` in [`fetch/encoding.ts`](../../scripts/miniatures/fetch/encoding.ts) is the one place the encoding is undone. pack-1 stays published.
- **`npm run miniatures:fetch`** ([script](../../scripts/miniatures/fetch.ts)) downloads `index.json`, checks it against the pin, downloads the bundles it needs, checks every file against both the index and the manifests, and writes only files that pass. `--bodies` fetches named bodies and their mounts; `--thumbnails` adds the thumbnails; a second run downloads nothing.
- **Without the files the app still works.** The Workshop lists everything from the manifests and draws a placeholder for a thumbnail that cannot load. Once the server confirms that a thumbnail does not exist (a 404), it says that some model files are missing: a development build names the fetch command, any other build says the files are not included in it. A thumbnail that fails for another reason, such as a dropped connection, does not produce that statement. A battle draws the built-in pieces, as it already does for any model that fails to load.
- **Tests that read model bytes** are skipped unless `MEKSTATION_REQUIRE_MODELS=1`, which turns a missing file into an error ([helper](../../src/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support.ts)). One CI job fetches the pack and runs them ([runner](../../scripts/ci/miniature-model-tests.mjs)).

**Known limit.** Downloading the files from inside an installed app is not in this pull request. Until it exists, a build made without running the fetch first contains no model files, and every battle draws the built-in pieces. This is the first follow-up.

## Verification

Facts confirmed in this branch on 19 December 2026 for this audit:

| Check                                                                                         | Result                                                                                                                                                |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gallery manifest                                                                              | 173 bodies, 610 appearances, 1,112 stock design IDs, 514 appearances with a design code; 1,220 GLB and 610 WebP files described                       |
| Mount manifest                                                                                | 42 mounts (Panther 19, Wasp 21, Catapult 2); 84 GLB and 42 WebP files described                                                                       |
| Both manifests together                                                                       | 1,304 GLB and 652 WebP files, 1,956 files, 1,727,713,082 bytes (1.61 GiB)                                                                             |
| Manifest SHA-256                                                                              | gallery `1f20902fb6e4f4f5929b701b1f1ff3c48610c1cf5a19ef2dc5c1a22a5b166911`; mounts `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| Recipe SHA-256 (start)                                                                        | Panther `4965fa01ebaba3dd…`; Wasp `14d9aeac89ae05ce…`                                                                                                 |
| Approvals in the recipes                                                                      | Panther 19, Wasp 21, Catapult C1 2, Catapult C3 0, Catapult K3 0                                                                                      |
| Ignore rules                                                                                  | `git check-ignore` ignores a gallery WebP and keeps both manifests                                                                                    |
| The fetch tests (`fetchPlan`, `fetchPack` and `fetchDisk` in `scripts/miniatures/__tests__/`) | 50 passed                                                                                                                                             |
| `src/components/gameplay/miniatureAssets/__tests__/missingModelFiles.test.tsx`                | 8 passed                                                                                                                                              |
| OpenSpec strict validation of the four changes                                                | Each change reported "is valid"                                                                                                                       |
| OpenSpec strict validation of every spec and change                                           | 264 passed, 0 failed                                                                                                                                  |
| OpenSpec CI quality, spec purpose lint, delta headers, roadmap ledger, terminology            | All passed                                                                                                                                            |

Checks run by the coordinator on the final tree of this branch on 19 December, before the commit:

| Check                                                                                                                           | Result                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full download from the published release with `npm run miniatures:fetch` (no `--from`) into an empty folder                     | 177 bundles fetched, 1,956 files written, 1,727,713,082 bytes, exit 0, 52 seconds on the development machine; all 1,956 files byte-identical to the build's; no temporary file left |
| One body and the thumbnails from the release (`--bodies atlas-as7-d --thumbnails`)                                              | 2 bundles fetched, 654 files written, all byte-identical                                                                                                                            |
| Model tests through the CI runner with the files required (`node scripts/ci/miniature-model-tests.mjs`)                         | 8 files, 101 passed, 0 failed, 0 skipped                                                                                                                                            |
| The same runner with one model file removed                                                                                     | exit 1, "no tests ran": the helper stops every file that needs models                                                                                                               |
| 110 unit test files (every test file on the branch and the readers of the files it changes), model files installed and required | 110 suites, 2,201 passed, 0 skipped                                                                                                                                                 |
| The same 110 files with every model file moved aside                                                                            | 110 suites, 2,158 passed, 43 skipped, 0 failed                                                                                                                                      |
| The suites that render the map panel (`src/components/gameplay/__tests__` and five named files)                                 | 112 suites, 1,073 passed                                                                                                                                                            |
| Typecheck of the app and of the scripts project                                                                                 | 0 errors each                                                                                                                                                                       |
| Lint on the whole repository                                                                                                    | 0 errors; the branch adds no warning (two files it edits were over the length limit before it)                                                                                      |
| Format check on every file of the branch                                                                                        | all correct                                                                                                                                                                         |
| Architecture invariants (`check-agent-invariants.mjs`)                                                                          | 0 violations                                                                                                                                                                        |
| CI tooling tests (`node --test scripts/ci/*.test.mjs`)                                                                          | 634 tests, 628 passed, 6 skipped (Windows-only skips), 0 failed                                                                                                                     |

An independent reviewer read the fetch code, the test helper, the Workshop notice and the CI steps. It found no way for a byte the manifests do not vouch for to reach `public/`, and six defects, of which five are fixed in this branch: the CI change filter now also fires on unit records; file names come from one owner (`miniatureAssets/pack.ts`); the Workshop notice needs a confirmed 404; leftover temporary files are removed and unnamed files reported; each download try has a time limit. The sixth is in [What is not done](#what-is-not-done): release builds do not fetch the pack.

Not run before the commit: the Playwright specs `e2e/miniature-assets.spec.ts`, `e2e/miniature-workshop.spec.ts` and `e2e/customizer-model.spec.ts` (Nightly tier, edited for 42 mounts) and a production build. The hosted results for this pull request, the Nightly run and the post-merge run are recorded on the pull request.

### After the first hosted run

The first hosted run on this pull request (run 50464441675, head `8bc0d79`) failed in five jobs. Four causes were in this branch and are fixed. One is an existing flake on main.

| Hosted failure                                                                                                       | Cause                                                                                                                                                                                                                      | Fix                                                                                      | Proof                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static Checks: "models each Jest step's env as the workflows set it"                                                 | The new "Miniature model tests" step starts Jest and was missing from the invariant test's model                                                                                                                           | The step carries the unit shard env and the model lists it                               | Invariant tests 25 of 25; a mutant that drops the step's env fails                                                                                                                                    |
| Unit Tests (2/4): `renderCounts.page.test.tsx`, 50 rows, 2 board commits where 1 is allowed                          | A miniature load that ended with nothing to draw still replaced the board's model map, so the board rendered again                                                                                                         | The map changes only when a design gains or loses its parts                              | New test red (2 renders), then green; the page test fails with the load delayed 60 ms or 120 ms before the fix and passes after                                                                       |
| Unit Tests (3/4): `mountLegSeat.test.ts`, "keeps the exact bytes of an upper seat"                                   | `x ** 2.4` rounds differently under Node 22 (CI) and Node 24 for 33 of the 256 channel values, and the value is written into the GLB as text                                                                               | A fixed table, `scripts/miniatures/srgbLinear.ts`, holding the published pack's values   | The mount builder's `--check` reproduces 84 GLBs, 42 previews and the manifest byte for byte under Node 22.22.0 and Node 24.15.0; the 20 builder test files pass under both (504 tests)               |
| E2E (3/6) stopped at the 600-second step limit; five tests on E2E (2/6) timed out on their first attempt             | A request for a missing model file never finished. The 404 body was not read, and behind the service worker the request stays in flight, so `waitForLoadState('networkidle')` never returned. PR builds have no model file | The loader aborts its request when the job settles; the thumbnail check cancels the body | On a production build without model files: before the fix 2 of 2 tests failed all three attempts (189 s); after it `tactical-action-menu.spec.ts` and `battle-view-3d.spec.ts` passed 13 of 13 (67 s) |
| E2E (4/6): `customizer-library-open.spec.ts:1577`, Achileus Light Battle Armor, `waitForResponse` timeout, line 1727 | Not from this branch: the same test failed at the same line on main in runs 50331687937 and 49873646965                                                                                                                    | None                                                                                     | The two main runs                                                                                                                                                                                     |

Browser specs on a local production build of `8bc0d79` with the model files installed, run with the Nightly flags:

| Spec                                | Result                                                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `customizer-mobile-loadout.spec.ts` | 5 passed                                                                                                        |
| `customizer-model.spec.ts`          | 1 passed                                                                                                        |
| `miniature-workshop.spec.ts`        | 5 passed                                                                                                        |
| `miniature-assets.spec.ts`          | 6 passed and 1 failed, in each of two runs after two checks were corrected; 7 passed on the merged tree (below) |

The two corrected checks were stale against the merged tree: a thumbnail selector that expected a relative `src`, and a route mark helper that expected a price plate where the board now paints only the heading arrow.

The failing test was "Quick Game keeps the selected stock design and displays its chosen miniature on Tabletop and Orbit". In Orbit on a desktop battle the drafted-route status (`battle-view-3d-route-total`) was drawn almost entirely below the bottom of the screen: 7% of it was visible. The status hangs under the camera turn buttons (`BattleView3D.tsx`), and the shared battle layout that this branch is built on puts those buttons on the bottom edge (`CompactBattle.module.css`). Both files are unchanged by this branch. The lane that owns them fixed the layout in `779093ea3f` on the sequenced-battle branch (#3654), which is merged into this branch at `aed793074f`.

The same test then showed a second problem, in the test itself. A drafted route flows in Orbit, so Orbit draws every frame, and under the software WebGL these runs use, a screenshot or a click then waits more than 10 seconds for a frame. The test now turns on reduced motion from that point, as `battle-view-3d.spec.ts` does, which draws the route once. With the position check set aside for one diagnostic run, the test then ran to its end on all three attempts with no other failure. How fast Orbit draws miniatures on a real graphics card has not been measured.

### After the second hosted run

The second hosted run (run 50468668582, head `29529cf`) passed Static Checks, unit shards 1, 2 and 4, all six E2E shards, the web build, both desktop build tests and the simulation job. The four fixes above held on hosted runners.

Unit Tests (3/4) failed on one test outside this branch: `packages/engine/src/engine/__tests__/InteractiveSession.localRandomResume.test.ts`, "every step boundary and mid-phase point resumes the next commands exactly", which took 33.9 seconds against its 30-second limit. The same test took 17.5 seconds on the first run of this pull request and 20.4 seconds on run 50462125103 of #3654. This branch changes nothing under `packages/engine/src/engine`, `src/utils/gameplay` or `src/lib`.

That run also showed the unit jobs close to their 12-minute limit: 412, 638, 698 and 718 seconds. On the first run shard 3 was stopped by the limit at 738 seconds. Two causes:

- This branch adds about 570 seconds of test file time to a suite of about 5,500. Two files are most of it: `stockMounts.test.ts` (124 to 177 seconds on a hosted runner) and `bodyDetail.test.ts` (114 to 127 seconds), each of which sweeps the whole catalog.
- The shard planner balances by `config/jest/test-durations.json`, and 1,015 unit files that take a second or more have no weight there, among them one of 331 seconds. Every unweighted file counts as 400 ms, so one new test file reorders them and the balance between shards is luck.

The table now has weights for this branch's 40 new test files of a second or more and for 27 other unweighted files of 20 seconds or more. Shard 4's allowance for its other steps rises by 44 seconds for the pack fetch and the model tests. No existing entry changed. To compare tables, the same file list was planned 300 times with one to eight extra unweighted files, and each plan was scored with the second run's file times:

| Table               | Plans with a job over 720 s | Longest estimated job |
| ------------------- | --------------------------- | --------------------- |
| Before              | 33 of 300                   | 780 s                 |
| With the 67 weights | 0 of 300                    | 641 s                 |

The estimate is file seconds divided by 3.75 (the ratio measured on three hosted runs with four workers) plus the median of that job's other steps. A slow runner can still exceed it.

On the merged tree `aed793074f`, on a local production build with the Nightly flags: `miniature-assets.spec.ts` passed 7 of 7 on the first attempt with the model files installed, and `battle-view-3d.spec.ts` with `tactical-action-menu.spec.ts` passed 13 of 13 with the model files removed, as a pull request build has them.

Recorded in the working notes during the install, not rerun for this audit: after the 42-mount install the builder's check rebuilt all 84 GLBs, 42 previews and the manifest byte for byte; the pack verifier passed with 42 mounts; and 77 test files that read the recipes, the pack or the catalog passed (1,436 tests). No mount has been viewed in the running game.

### After merge

- **#3654 and this pull request (#3657)** merged on 19 December: #3654 at 17:23 UTC as `8cbb31346a`, #3657 at 18:09 UTC as `0d8b51b97c`. The merged tree equals the tested head, and only the two manifests are tracked under `public/`. Main's PR Checks passed on both commits.
- **Nightly 50474331613** on `54fd1b0877`, the head before merge, failed in five places this work caused. **#3659** fixed them and merged as `c70fa71ff0`:
  - The screen inventory guard had no entry for `/gameplay/miniatures`.
  - `quick-play.spec.ts` matched a third "Atlas AS7-D" text, from the miniature picker's label.
  - In `customizer-layout-workbench.spec.ts`, the Model toggle in the section bar pushed edit history off the rail and narrowed the phone selector. It now leads the header controls, and stays in the section bar below 360 px, where the header has no room for another 44 px control.
  - `miniature-assets.spec.ts` hit a screenshot timeout with Orbit redrawing every frame. The test now turns on reduced motion after its turn checks.

  On a local production build with the Nightly flags, these specs and the related customizer specs passed (50 of 51, then 21 of 21 after the 360 px rule), and so did the viewport sweep of the workshop. The hosted run of #3659 passed with no retries. The other failures in that Nightly are outside this work and are with the Phase 6 coordinator: application palettes, the Search placeholder, Scenario Pack Recapture, a parity reopen, and the Coverage and E2E shard 2 times.

- **#3658 (pack-2 reader)** merged at `28c3b555be`. On its hosted run, unit shard 4 fetched the whole release in 16 seconds, then the model tests ran: 102 passed, 0 skipped.

## The owner's decisions

The owner's words, with the date and approximate UTC time recorded in the working notes.

- **17 December:** "Yeah let's go ahead and try that on those three and see how it actually looks in game." Then: "I like this, just shelve it for right now … Get fable to review the plan and standardize this type of connections".
- **18 December:** "I want you to continue this work until everything is done" and "spawn subagents as needed for everything, just do it correctly and verify".
- **18 December, mid-run:** "after we get this first round of stuff fixed, lets inventory all the other changes that need made and then stop for now so I can look over what to do and how".
- **18 December, about 18:50:** "Finish the failures from the round so they're done".
- **18 December, about 20:56,** on the first leg pod: "It's horizontally attached? why isn't the pod flat vertically attached?"
- **18 December, about 21:00 to 21:10,** the connection rule:
  - "So if we're just a single SRM2, it should be perfectly available to go flat against the leg for an SRM4 or an SRM6 you need to adjust the connection point to have it go two columns and then adding additional two rows as you go down. That way the smallest SRM is flat against the model but then when it becomes a cube or a rectangle like a 2x3 rectangle for the larger SRMs you don't have to really worry about it because it's going to be the most flat by going the direction that it's going. the only outlier is the SRM2 really"
  - "We are basically looking for all of our weapons to be as flush as possible against the unit at all times and just orienting it if it has some kind of oblong dimensions the way it needs to be to not jut out as much as possible."
  - "the connection point for different tiers of weapons that have different stuff going on like SRMs and LRMs that expand into different amounts of missiles can be thought out in a way that has different connection points based on the different locations they need to end up at. It'll also depend on orientation. So an LRM5 in the foot would just be one column of five but an LRM5 on the torso would be 5 like flat instead of vertical. So it really depends on where the thing is mounting"
- **18 December, about 22:57:** "yes redo the wasp chest and panther forearm the flush way".
- **18 December, about 23:04:** "accept it, keep the small leg weapons flush".
- **18 December, about 23:20:** "keep going until all three are done".
- **19 December, shortly before 04:08:** "side, go ahead and reinstall the three panthers".
- **19 December, shortly before 05:08:** "install the rest of the approved panther and wasp drafts".
- **19 December, between 05:35 and 07:23:** "get this wrapped up and passing PR'd and committed into the project", "either ship & merge, or cleanup everything from this point forward until done", "Yeah we need to package the models elsewhere and then get a manifest and pull all the resources down to keep the install light enough to go fast", and "Alright, time to make, move and figure out structure on an entirely separate repo".
- **19 December, about 17:20:** "Keep merging", given after the report that this pull request could merge only after #3654.

## What is not done

- **In-app download** of the model files (see the known limit above).
- **Release, desktop and Docker builds** do not run the fetch (`release.yml`, `desktop-packs.yml`, the Docker image). A packaged app has no model files and draws the built-in pieces until either those builds fetch the pack or the in-app download exists.
- **Catapult:** four drafts not installed and not checked against the flush rule; C1b not drafted.
- **WSP-3S TAG:** the design carries a TAG that its mount does not draw. It needs a TAG part and a "depicted" entry so the board checks the viewer was shown it.
- **Every other body,** and the builder work several of them need: cutting a weapon off a welded sculpt and joining two-part prints.
- **Unit records without a facing,** which block some designs (see [Blocked](#blocked)).
- **Quick Game's model picker** has no Show Fitted Weapon Mounts switch; only the Workshop does.
- **Browser checks:** no mount has been viewed in Tabletop or Orbit in the running game by a person. The Playwright specs for this flow have run on a local production build and pass (see [After the second hosted run](#after-the-second-hosted-run)).
- **Orbit's frame rate with miniatures** has not been measured on a real graphics card. Under software WebGL a flowing route in Orbit leaves a click waiting more than 10 seconds.
- **A Nightly run after #3659** has not run yet. The next scheduled Nightly will show whether its five fixes hold on hosted runners.
- **pack-3** (another lossless encoding) is being measured in the pack repository. Nothing changes without the owner's decision.
- **The Jest weights table** still lacks about 950 files of one to 20 seconds. A full refresh from complete main runs is due.
- **The two catalog sweeps** in `stockMounts.test.ts` and `bodyDetail.test.ts` run in the unit shards on every code pull request. They fit the `corpus` project, which runs only when its inputs change; moving them is not done.
- **The new lying pose** changes every fallen model and has not been viewed in the game.
- **Split delivery** (one shared body file plus a small file per design) is not built; every mount is a complete pair.
- **Open rollout tasks** are listed in [`roll-out-prepared-weapon-mounts/tasks.md`](../../openspec/changes/roll-out-prepared-weapon-mounts/tasks.md).

## Rights

Every gallery appearance and mount keeps its artist, source and license in the manifests and model files. The sources are listed in [`scripts/miniatures/sources.json`](../../scripts/miniatures/sources.json). Of its 184 sources, 147 are CC BY-NC-SA 4.0, 7 CC BY-NC 4.0, 22 CC BY 4.0, 7 CC BY-SA 3.0 and 1 CC0. A license on a print does not clear the underlying design for commercial use or redistribution; review that before any release outside this project.

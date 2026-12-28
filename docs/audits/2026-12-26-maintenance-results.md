# MekStation cleanup and performance evidence | 26 December 2026

**Keep the four source packages. The local candidate reduces first-use work, particularly catalog loading and whole-map line of sight. It also makes the first campaign request after Home slower.** Keep the import and projection changes together for the next comparison. The defects first found in the new standalone runner are fixed, as described under [After the wrap-up](#after-the-wrap-up).

This updates the [structural assessment](2026-12-26-codebase-cleanup-plan.md) and [hardware and packaging audit](2026-12-26-maintenance-and-packaging.md). The baseline is `dc1ba41e2d454c6dce90a725a965a7773046a978` on the checked main branch. The candidate uses that revision plus the uncommitted maintenance edits in the frozen manifest, with 60 modified or new paths and one old test fragment removed. The two production build IDs are `1798337752626` and `1798341309110`. No commit, release, miniature activation or change to CI acceptance limits is part of this evidence.

The metric table gives medians, minima and maxima, units and sample counts for 274 comparisons. Interactive timings cover the main actions. The recalculation script checks the nine archived inputs and the reported test and process results. Run it beside those inputs. The table includes multiple measures of the same samples. It cannot establish 274 independent improvements.

## Ownership and what changed

| Owner                  | Changes in the candidate                                                                                                                                                                                                                                                   | Next decision                                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine                 | Compute the shooter's sensor and demolition restrictions once per map projection. Retain target-specific checks. Retire a test-only terrain calculator and move its useful cases to the live rules. Remove unused command diagnostics without changing the event payloads. | Keep the prepared shooter check private to the projection if another caller appears. Keep targets, fog and movement in the per-hex path.                  |
| Play                   | Isolate the spares needed for refit calculations. Keep the existing public export and the single authoritative store.                                                                                                                                                      | Profile a real saved campaign from opening through one day advance and persistence before deferring more logic.                                           |
| Server and Pages API   | Separate small HTTP helpers, database initialization and stored campaign reads. Preserve the public facade and initialize the force resolver on paths that use it.                                                                                                         | Exercise successful counts and populated campaign reads under the dependency mocks. Inspect the first request after Home separately.                      |
| Web                    | Repair stale customizer routing decisions and remove unused imports across packages. The route now uses the current unit and tab.                                                                                                                                          | Keep launch and recovery workflows in page modules. The Workshop catalog still has one allowed build-time server import. Revisit it after miniature work. |
| Desktop and standalone | Add isolated measurements of startup, first and repeat requests, process sampling, payload and route inventory. Constrain the configured Windows installer to x64.                                                                                                         | Prove native loading and upgrade behavior on each shipped OS and architecture. Fix the storage issues before packaging.                                   |

The path scanner found the catalog route reaching 2,094 source modules before and 429 after. Campaign reads went from 2,094 to 320. These are static paths, including modules a branch may never execute. The independent comparison matched 136 cases with simulated external dependencies. The campaign entry experiment in Node and jsdom loaded 996 modules in place of 1,188 and reduced median import plus mount from 770.94 to 657.89 ms in five pairs. Production browser results follow.

## First use and subsequent interactions

One shared Linux x64 workstation ran Node 26.15.1 and Chromium 161.0.8219.4 on an AMD Ryzen AI Max+ 395 with Radeon 8060S, 32 logical processors and about 117.5 GiB RAM. Versions and settings were held constant within each comparison. No application network traffic beyond loopback was needed. A fresh process can still use warm filesystem caches. The synthetic 4× slowdown affects Chromium CPU work only.

| Median milliseconds                          | Baseline | Candidate | Candidate lower |
| -------------------------------------------- | -------: | --------: | --------------: |
| Both Home counts visible                     |    630.3 |     420.4 |          5 of 5 |
| Home through Gameplay to empty campaign list |    907.0 |     720.4 |          5 of 5 |
| Final click to list                          |    145.7 |     162.4 |          1 of 5 |
| Campaign GET after Home                      |     10.4 |      33.9 |          0 of 5 |
| Whole trip with 4× slowdown                  |  1,419.3 |   1,232.5 |          5 of 5 |
| Campaign GET after Home with 4× slowdown     |      8.3 |      29.9 |          0 of 5 |
| Direct list visit on warm server             |    216.6 |     205.3 |          4 of 7 |
| Repeat visit on warm server                  |    159.4 |     142.7 |          7 of 7 |
| Open join panel on warm server               |     30.4 |      30.9 |          3 of 7 |
| Open creation form on warm server            |     63.4 |      63.5 |          3 of 7 |

The Home runs alternated the order of the two builds with a new server and browser context each time, using one Chromium process. They waited for both counts, then navigated to Gameplay and Campaigns. The direct visits used a warm server and fresh browser per sample, excluding warm-up. The largest follow-on penalty occurs when Home no longer loads the later campaign handler's dependencies. Compare a deliberate preload only if it improves that action without undoing the first-use gain. Direct list script transfer fell by 126,794 bytes. At 4× slowdown the longest task in the Home journey went from 176 to 161 ms and total blocking time from 226 to 208 ms. The page still blocks for perceptible periods.

| Isolated API response, median ms | First baseline | First candidate | Repeat baseline | Repeat candidate |
| -------------------------------- | -------------: | --------------: | --------------: | ---------------: |
| Default count                    |         373.91 |          183.78 |            2.54 |             3.03 |
| All-family count                 |         393.77 |          186.38 |            2.80 |             2.73 |
| Catalog without BV               |         369.13 |          188.23 |           10.92 |            10.63 |
| Full catalog                     |         392.03 |          193.06 |            9.90 |            10.77 |
| Full catalog after waiting 1.4 s |          12.18 |           12.40 |           10.80 |            11.76 |
| One saved campaign               |         394.84 |          146.67 |            3.81 |             2.98 |
| 25 saved campaigns               |         399.24 |          150.13 |            6.22 |             3.98 |
| 100 saved campaigns              |         379.79 |          160.71 |            9.59 |             8.89 |

Catalog trials used five processes per request form and version, grouped by build. Hashes matched across copies. First full-response process CPU went from 540 to 230 ms, sampled at the host's clock-tick resolution. The 1.4 s delay lets background startup do work before the request. Campaign trials used five pairs per population, disposable SQLite files, copies of a campaign created in the isolated UI, and one unreadable row. Successful counts and both body and omission-header hashes matched. These are repeated copies of a small save, so extrapolation to long-running campaigns would be unreliable.

## Battle latency and process work

Each scenario used one warm-up and six measured pairs in alternating order, with 30 samples per repeated action. The table reports the median of the six run medians and the median of the six run p95s. It does not pool trials. Sessions used seed `20261118`, distinct board states and recorded 646 and 2,485 final events. Compare each scenario to its own baseline. No committed replay fixture or golden was refreshed.

| Action in ms                | Baseline p50 | Candidate p50 | Baseline p95 | Candidate p95 |
| --------------------------- | -----------: | ------------: | -----------: | ------------: |
| 8 units, project whole map  |        72.57 |         58.34 |        89.29 |         78.39 |
| 8 units, commit move        |         2.04 |          2.08 |         3.22 |          3.00 |
| 8 units, bot move decision  |         7.40 |          7.89 |         9.92 |         11.05 |
| 8 units, weapon attack      |         1.19 |          1.22 |         1.80 |          1.77 |
| 24 units, project whole map |        56.87 |         38.60 |        63.15 |         46.02 |
| 24 units, commit move       |         2.58 |          2.66 |         3.99 |          4.14 |
| 24 units, bot move decision |        25.34 |         25.02 |        31.87 |         30.58 |
| 24 units, weapon attack     |         0.91 |          0.90 |         1.51 |          1.37 |

Both map medians improved in all six pairs. Full process wall time fell from 5.575 to 5.180 s and from 11.205 to 10.505 s. The small bot scenario and both move-commit medians got slower. Investigate those before claiming a general gameplay gain. Samples and process measurements include individual timings, user and system CPU and advisory peak RSS. Trials sometimes paused between runs to share the machine. Independent checks matched 535 projected hex records across 55 projections and 153 helper contexts. In one 61-hex case the sensor and demolition checks each fell from 122 calls to one. At that point, supplying shooter state where a complete shot was expected could skip target checks. That is now guarded.

## Packaging and remaining failure modes

Five launches of each standalone image on isolated ports made 30 HTTP requests per image. All returned 200. Each process stopped cleanly and both input images retained their original hashes. This sequence asks for Home and health before the catalog and repeats all three. The baseline used identical ordering.

- Median listener readiness went from 268 to 247 ms. The slowest launch went from 966 to 1,561 ms. Measure more launches before treating readiness as improved.
- Median Home completion went from 83.46 to 83.77 ms. The first catalog response went from 349.74 to 122.60 ms and the repeat from 8.68 to 9.47 ms.
- Median cumulative server CPU after six requests went from 888 to 556 ms. Median process peak RSS went from 206.6 to 175.2 decimal MB. Both exclude the entire Electron process tree.
- One build per version took 19.72 and 18.38 s. Standalone inventory grew from 15,962 files and 247,632,436 bytes to 16,015 and 248,578,040 bytes. Campaign list route gzip fell from 1,034,555 to 909,038 bytes and detail from 1,433,677 to 1,338,090. Manifest sums can share chunks and do not predict installed size. All size, heap and memory numbers are advisory.

The staged Linux desktop check used the existing Electron 43.10.0 runtime and a virtual Wayland desktop. All 16 locked runtime packages matched. Node ABI 147 and Electron ABI 148 each completed a 1,000-row transaction using the shipped SQLite 13.2.0 binding. All three runs loaded the window and stopped the server. Observed window times were 1,098, 1,052 and 2,549 ms with 500 ms health polling. These checks cover a staged application. They do not validate an installer, update, rollback or physical GPU.

Strict asset validation found 606 of 606 required files. Separate optional-pack checks measured zero, 1,954 and 1,956 valid manifest entries out of 1,956. The partial copy omitted one thumbnail and contained a damaged second thumbnail. In one browser journey per state the final candidate created, saved and reopened a campaign each time. Out of 21 catalog tiles, the absent, partial and complete copies showed 21, 12 and zero placeholders. The only HTTP errors were four, one and zero expected missing thumbnail requests. Several tiles reuse the same file. One damaged image was served but could not decode. These observations cover the onboarding images and fallback paths, not every 3D model or an interrupted installer. No miniature source or published pack was changed.

**The benchmark defects found in review are fixed.** The first review and its counterexamples showed three problems: a directory could pass as a runtime bundle, a late or unterminated error could be missed, and read-only folders could leave a trial copy behind. The production samples above predate the fixes but had separate runtime and shutdown checks.

## After the wrap-up

Three follow-up patches were reviewed independently and added late on 26 December. The performance and build figures above were measured before them and have not been repeated.

| Area                             | Change                                                                                                                                                                                                                  | Checks on the integrated files                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standalone runner                | Bundles must be regular, nonempty files. Errors are caught when they arrive early, without a final newline or during shutdown. Trial copies can always be removed. Invalid timeouts are refused before a server starts. | 63 Node tests and 17 Jest tests passed, and two Windows-only tests were skipped. All ten counterexamples now give the right result and leave no copies. |
| Combat map                       | A prepared shot is reused only when the shooter, target and firing history all match.                                                                                                                                   | 212 tests passed. 47 projections with 2,505 map cells matched the output from before the patch.                                                         |
| Campaign entry                   | The page imports its count helper directly, so it loads 988 modules instead of 995.                                                                                                                                     | 198 tests passed.                                                                                                                                       |
| Command screen and terrain tests | An unused diagnostic helper is gone. Tests now fail on a duplicate terrain modifier or a leaked game master note.                                                                                                       | 420 tests passed across 13 suites, some of them also counted above.                                                                                     |

- **No speed gain is claimed for these patches.** Whole-map median time was flat at 56.28 and 56.23 ms, and the p95 rose from 72.3 to 74.4 ms, slower in five of six pairs. The campaign entry probe was also slightly slower overall.
- **One risk remains in the combat helper.** A future caller could prepare the check with the wrong shooter. The only current caller prepares its own.
- **Still to repeat on the final files:** the production build, the packaged server launches and the staged desktop check. None of the fixes has been tested on Windows or macOS.

## Verification and what to do next

- All six typecheck projects completed. Named Jest results contain 74 nonempty suites, 1,367 passing tests and no pending cases. Six Node test files passed 53 tests. Five baseline desktop suites passed 46 tests. The 136 differential API checks are separate.
- The domain check passed 21 rules and the invariant check passed 14,876 files. The boundary check covered 6,451 production files and 4,137 test files with one listed exception. Web tests remain outside that check. Formatting passed on 60 paths. The diff check passed.
- Touched-file lint showed 27 earlier warnings and eight remaining warnings, with no errors. The 44 baseline and 58 candidate lintable paths differ due to added and renamed files. All remaining warnings were present for the same paths and rules on the baseline. Five concern file length and three concern missing return annotations. No file-size gate is proposed.
- Before merging, retain separate refactor and behavior checks, compare against moving main in an appropriate worktree, and exercise successful populated reads. Keep gameplay and replay decisions separate. This assessment does not authorize any of those edits.
- Before distribution, use the [hardware plan](2026-12-26-maintenance-and-packaging.md#hardware-evidence-and-next-tests) on actual integrated graphics, low-memory machines, Windows x64, macOS Intel and Apple Silicon, Linux desktop and container targets. Add a first run offline, a pack interruption, a real upgrade preserving saves, suspend and reconnect, and a ten-minute frame-time and process-tree trace. Report per-device distributions and functional failures. Physical hardware coverage remains open.

## Reproduce

Use the same frozen candidate and the recorded Node version. These commands use existing dependencies. Build only in an isolated checkout with the required assets. Use a fresh external report path for every measurement. Preserve existing standalone output and user profiles.

```sh
npm run typecheck
npm run qc:boundaries
npm run qc:agent-invariants
npm run qc:domain-ownership
npm run validate:assets:strict
node --import tsx scripts/perf/campaign-entry-harness.ts --repeats=5
npm run perf:engine -- --quick --scenario=u8-32x34-e500 --seed=20261118 --no-cache --no-call-counts
npm run perf:engine -- --quick --scenario=u24-32x34-e500 --seed=20261118 --no-cache --no-call-counts
env -u NEXT_PUBLIC_E2E_MODE -u NEXT_PUBLIC_E2E_TEST NEXT_TELEMETRY_DISABLED=1 npm run build
node scripts/ci/check-server-runtime.mjs --image .next/standalone
node scripts/next/native-bindings.mjs .next/standalone
node scripts/perf/standalone-measure.mjs --image .next/standalone --trials 5 --out "$NEW_REPORT"
```

The test list, named-suite verifier, browser driver, direct browser driver, catalog driver, populated list driver and desktop staging steps document the local setup. Their output locations are specific to these trials. Use new output folders for reruns. No wide suite, CI change or publishing step is implied.

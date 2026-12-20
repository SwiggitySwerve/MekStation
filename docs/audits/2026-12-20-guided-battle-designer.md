# Guided Battle and saved designs, 2026-12-20

The local trial used main `b2b4d84c89` plus the [Guided Battle](../../openspec/changes/add-guided-battle-demo/design.md), [Designer](../../openspec/changes/complete-designer-journey/design.md) and [shared header](../../openspec/changes/compact-battle-header/design.md) changes. The player guides cover [playback](../features/playing-a-battle.md#try-a-battle-or-watch-a-replay) and [saved designs](../features/designing-a-unit.md).

## Guided Battle

At `/gameplay/demo`, Switchback Pass can show one, two or four units per side. The browser exercised stepping, seeking across a hit, looping, changing team size, turning the map, keyboard focus, reduced motion and returning from the log. No live game write was observed. The lesson uses authored rolls, hit locations and outcomes. It does not simulate a complete live turn or replace replay.

At 1440 × 900 the desktop log now fits 28 complete lines, up from 13. The first screen uses 28 px rows. Touch rows keep a 44 px minimum. The initial icon positions varied by 72.52 px. The [layout check](../../e2e/helpers/guideLayout.ts) measures all 69 icons in the four-unit lesson, allows at most one pixel of horizontal drift and checks the actual paint on both silver blades.

The four-unit lesson has 68 playback steps. There are 17 weapon declaration lines and 17 shot lines. Step 48 has two lines, one for the medium laser and one for the PPC. Tapping either selects the same step. At 320 × 568 and 200% text size, tapping the second line showed both full weapon names in the caption. Reopening the log kept both lines selected and clear of the turn heading. The [unit test](../../src/components/gameplay/battleDemo/__tests__/DemoInspector.timeline.test.tsx) checks the short names in declaration and firing order.

A page-width check missed broken words and a clipped table. The [browser test](../../e2e/guided-battle.spec.ts) now inspects text ranges and local scroll extents. It walks all 68 actions with details open at 200% root text size, forward at 320 × 460 and back at 568 × 320. The first run caught both heat summaries (steps 36 and 67) and the portrait volley at 56. The corrected tables show the following results.

| Action                           | Visible result                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gravel fires an AC/20 at Lantern | LT loses 16 armor and 4 internal, total −20. The shooter, target, roll and weapon appear once.                                 |
| Halyard lands on Sorrel          | Sorrel loses LA 5, LT 7 and RA 5, total −17. Halyard loses LL 6 and RL 5 on landing, total −11.                                |
| Nine-shot volley                 | Eight hits grouped by target. Individual reviews give the weapon and roll. A miss or a frame before contact reveals no damage. |
| Final shot                       | The total counts only the eight remaining center torso points.                                                                 |

Seven deliberate changes failed their tests. They dropped repeated location hits, counted damage beyond destruction, discarded later shots on a target, made run and walk share an icon, lost the log's selected position, exposed unchanged armor rows or hid the second declared weapon. All were restored.

A separate fog test caught a passenger leaking through its visible carrier. The board now draws only disclosed passengers on the carrier. An unseen passenger with a recorded hex appears there as an unknown contact without a carrier link. Without a recorded hex it has no marker or accessible name.

Two [transport tests](../../src/components/gameplay/battleDemo/__tests__/DemoTransport.test.tsx) showed that hovering over Previous or Next could reveal the outcome of a shot. Both controls now identify the shooter, weapon and target without the result. The phone test also caught the loss of live updates when the details dialog replaced the caption. It now checks for a polite live region. No physical device or screen reader was used.

## Header and phone editor

The regular header, mobile menu and editor share the unboxed 40 px emblem and the vector wordmark. The editor drops the wordmark on tablets and the emblem on phones to keep the commands accessible. Live battle keeps its existing roster, turn controls and site navigation toggle.

The [editor test](../../e2e/customizer-header-icons.spec.ts) caught 26 px of transient header overflow during a tablet-to-phone resize. It also caught a clipped Colour Key, section name, unit name and heat warning at 320 px. CSS now hides the desktop save label immediately, reduces toolbar padding and gives the section name priority over its counter. The position stays in the accessible name. The 320 px Atlas test now fits the heat warning and amount in one 44 px button.

## Saved designs

- The [browser journey](../../e2e/designer-journey.spec.ts) opens a stock Atlas, edits and saves it, compares its changed armor to the recorded original, checks eligibility, reads the MTF back and handles an import name conflict without overwriting the original. A Scorpion BLK exercises the phone path. A Shilone armor error links to its correcting input and disappears after correction.
- A saved design's own ID and version belong to its save receipt. Without a recorded original the comparison asks for a base. The integration check also keeps an existing dirty tab intact.
- Saved Manticore and Stuka records survived a database reopen, played a ground-map turn through firing and replayed. Solo refused both custom records. This exercises combat admission and the existing ground-map engine. It adds no flight model or new Quick Game choices. Quick Game and Solo still limit custom picks to BattleMechs. Capital ships remain view-only.
- Battle Armor tests use the BLK writer and importer. Before the fix an equivalent trooper label with extra spaces raised a false warning and a slotless jump jet moved into the squad went unreported. The comparison now uses the same block parser as the writer. Moving a trooper item, losing an anti-personnel flag or changing the slotless block produces a caveat. A successful check describes only what MekStation read back.
- [Comparison tests](../../src/pages-modules/compare/__tests__/designCompareLoader.test.ts) exposed mismatched responses for the current save, an older revision and a stock unit. The comparison now stops if the returned identity, revision or stock family differs. A separate test sent the download service another unit with the same name and version. It now asks the player to reload. Eligibility identifies the checked save and excludes unsaved edits.
- Untouched Battle Armor, infantry and ProtoMech saves now pass through the same editor conversions as their originals. Tests distinguish a squad's size from tonnage and zero armor from missing armor. They also check infantry weapons and ProtoMech armor by location.
- A raw or wrapped BLK backup with an explicitly blank model now reopens under a new id. The download preview warns about moved secondary slots on split and spread weapons and ignores changes in slot order alone.

## Findings from PR #3675

The first hosted run on `f9537b2850` caught two gaps in the original trial.

- The [domain ownership check](../../scripts/__tests__/check-domain-ownership.test.ts) caught a dependency from the lesson on live game initialization. The [component damage helper](../../src/utils/gameplay/componentDamage.ts) now owns the empty state. The session and attack modules retain their exports. Simulation keeps its own instance. All 13 fields matched the three previous definitions in value and order. A deliberate shallow copy passed value comparison but failed the check for shared nested state. The simulation file was restored byte for byte before repeating the trial.
- Both phone editors had put the checks button in the five-item statistics group. It took a second row at 390 px and split the infantry BV value across lines. The button now shares the section picker row. The [save and reopen tests](../../e2e/customizer-library-open.spec.ts) check the five statistics, the three-and-two layout at 320 px, intact words, a 44 px touch target, the panel bounds and focus return on Escape. All eight cases passed without retries across Chromium, WebKit and Firefox, including both 1440 px Chromium cases.

The expanded trial passed **2,790 tests in 131 suites** and **44 browser cases** (30 Chromium, seven WebKit, seven Firefox). Every selected suite ran tests. No browser case was skipped or retried. The first isolated API route process exited on Windows with code `-1073740791` before writing results. A fresh run with `--no-cache --logHeapUsage` passed all 748 tests. The cause of the exit remains unknown.

### Comparison refresh, search and phone layout

The [full Chromium run](https://github.com/SwiggitySwerve/MekStation/actions/runs/50602148369/job/156139517104) reported React hydration error 418 on opening and refreshing `/compare`. The failure stopped the 12 following cases in that serial group. The two required PR checks passed on `6abc58e203`, but the local production build still reproduced the error. The static page had no query and the first browser render could already show stock controls. Both modes now start with the same heading. The [page tests](../../src/pages-modules/compare/__tests__/comparePage.test.tsx) also caught a change that showed the stock picker on mount while a saved link was still resolving.

The first Atlas search exposed a separate delay. Both stock pickers requested Battle Value calculations for units they only needed to list. They now request the [catalog index](../../src/pages-modules/api/catalogRoute.ts) with `includeBV=false`. One first request on each of two fresh local servers took 11,805 ms before the change and 60 ms on the revised build, measured through the end of the response in Chromium. These observations are advisory. The [real-service tests](../../src/__tests__/api/catalog.countEquivalence.test.ts) compare the rows and order, check for unit-file reads and distinguish an unavailable family from a search with no matches. The full catalog and count-only requests retain their previous behavior. Returning an old BV from the index deliberately failed both opt-out cases.

At 320 px the old empty result repeated a long query and exceeded its box by 270 px. At 200% text size the heading extended 78 px past the screen, the search hint was cut off and Firefox measured 4 px of overflow inside Remove. The two modes now share a compact heading and a single empty-search message. The [Designer journey](../../e2e/designer-journey.spec.ts) checks the hint width, the selected Atlas, touch targets and removal. It waits for background equipment reads before refreshing because WebKit cancelled those reads on immediate reload. The separate [Chromium route test](../../e2e/app-shell-route-proof.spec.ts) still reloads as soon as the controls appear. Changes to the stock presentation or either catalog route file now select the Designer journey on PRs.

The revised trial passed **2,850 tests in 137 suites** and **81 browser cases** (65 Chromium, eight WebKit and eight Firefox). All 34 app-shell cases ran, including the 12 that the earlier failure blocked. No browser case was retried or skipped. The isolated Windows API route process again exited with code `-1073740791` before producing results. A fresh run with `--no-cache --logHeapUsage --verbose` passed all 748 tests. The cause of the exit remains unknown.

### Guided Battle in the viewport sweep

The [second full Chromium run](https://github.com/SwiggitySwerve/MekStation/actions/runs/50605430351/job/156149747458) caught a missing screen classification for `/gameplay/demo`. The [inventory guard](../../e2e/layout-sweep/screenInventory.guard.spec.ts) reproduced it locally. The lesson now opens directly in the [viewport sweep](../../e2e/layout-sweep/screenInventory.standalone-primary.ts). At 375, 768, 1024 and 1280 px, the sweep checks for horizontal overflow, a painted hex map, an enabled playback control and space between Previous, Play or Pause, and Next. Moving the middle button 16 px to the right on phones passed all six structural checks but failed the overlap check at 375 px. Restoring the original layout passed all seven cases.

The combined trial passed **2,889 tests in 141 Jest suites** and **124 Playwright cases** (108 Chromium, eight WebKit and eight Firefox). The additional cases cover the six inventory checks and 37 directly accessible screens. Guided Battle and comparison used no layout exceptions. Six other screens retained existing exceptions for individual checks. The separate Workshop Internals failure in that hosted run concerns the artist preview and is outside these local layout checks.

## Original trial and limits

The original Jest trial passed **2,405 tests in 113 suites** with no skips or pending tests. All 77 changed suites and 36 neighboring suites had a passing result line and at least one executed test. Guided Battle, board and navigation accounted for 676 tests in 49 suites. Designer accounted for 1,729 tests in 64 suites.

Three Windows runs exited with code `-1073740791` after the equipment identity suite reported a pass. They produced no final result file. The cause remains unknown. The final trial ran four serial Jest processes with one worker each. The equipment identity suite passed 89 tests on its own and the API route suite passed 748. The other 62 Designer suites passed 892 tests together. Guided Battle ran separately.

Earlier runs caught an obsolete self-reference assertion, a desktop slider test using a phone viewport and two integration tests looking for extended explanations in the compact caption. The [page test](../../src/__tests__/pages/gameplay/guidedBattle.test.tsx) now checks both the short outcome and the full desktop explanation. Seeking back hides the roll and destruction in the caption and tooltip.

The [browser selection tests](../../scripts/playwright/shared-flows.test.mjs) caught missing paths for the editor menu and aerospace armor controls. Changes to those files now select the related browser journeys in PR checks.

The production browser trial passed **36 browser cases** without retries or skips. Chromium covered 26 cases across the two journeys, sheet accessibility, fighter save and reopen, print, navigation, live roster and editor controls. WebKit and Firefox each repeated five phone cases using a local project configuration. These were simulated viewports and touch input. Firefox reported a difference of 0.00012 CSS px for the shared edge between two lines. The cross-browser check allows less than 0.005 CSS px there and still tests each weapon for wrapping, clipping and overlap.

The trial used Node 24, Webpack, the root `server.js`, one browser worker and `MEKSTATION_REQUIRE_MODELS=1`. All eight board models were checked against their manifest. Strict asset validation found all 606 record-sheet assets. Turbopack rejected the external dependency junction and standalone hydration refused to write through it. The local trial therefore covers the production root server. The regular build and standalone path need hosted CI.

Run the Chromium cases with the repository's [browser checklist](../../e2e/TESTING_CHECKLIST.md). The first clean Chromium run took 65,879 ms across seven Guided Battle tests and 18,335 ms across three Designer tests. These sums supply initial local scheduling weights in `config/playwright/ci-durations.json`. The historical hosted run IDs are unchanged.

```sh
node scripts/playwright/run-playwright.mjs test guided-battle.spec.ts designer-journey.spec.ts --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test app-shell-route-proof.spec.ts --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test e2e/layout-sweep/screenInventory.guard.spec.ts e2e/layout-sweep/viewport-layout-sweep.spec.ts --grep-invert "pack-seeded" --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test customizer-library-open.spec.ts customizer-sheet-accessibility.spec.ts --grep "fighter: edit, save|phone sheet accessibility" --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test customizer-library-open.spec.ts --grep "focused editor sections for" --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test customizer-header-icons.spec.ts mobile-navigation.spec.ts combat-turn-rail-regression.spec.ts --grep "keeps one unboxed MekStation mark|turn order and wordmark|customizer header symbols|separates duplicate allies|keeps touch targets usable in a roster|fits three touch cells" --project=chromium --workers=1 --retries=0
node scripts/playwright/run-playwright.mjs test customizer-layout-workbench.spec.ts --grep "workbench preserves readable metrics|critical locations fit below pinned tools|active section remains visible after viewport resize|heat explanations reconcile and phone navigation" --project=chromium --workers=1 --retries=0
```

Before merging, compare intervening main changes against the changed paths and the test inputs, including unit data, contracts, generated schemas, catalog, loaders, playback, board layout and browser helpers. Repeat the affected trial where necessary. Run the same checks on the exact merge commit and report the post-merge result separately.

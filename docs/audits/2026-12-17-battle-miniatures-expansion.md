# Battle miniature expansion and integration review

17 December 2026 · Local shared worktree · Base commit `ca682cc86f08c260a7d46d0b4aebdcdd452ae370`

@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
@spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md

**Later state, 19 December 2026.** Git now keeps only the two manifests. The model files are downloaded by `npm run miniatures:fetch` from a separate release. See [the 19 December audit](2026-12-19-miniatures-ship.md). The packages, logs and offline pages this audit names were kept in a local review folder outside the repository. They are named here as plain text, not linked, because they are not part of the repository.

## What a player can use

The [installed collection](../../public/miniatures/manifest.json) has **610 selectable appearances** from 184 listings by 26 artists. It covers 1,112 stock designs across 173 chassis, mass and configuration groups. The 431 additions preserve all 537 model and preview files from the [179-appearance collection](2026-12-17-battle-miniatures.md). Each appearance has a board GLB, a studio GLB and a transparent WebP. There are 563 models with a rotating upper body and 47 rigid models.

1. Open **Quick Game → Browse 3D models** or enable **3D models only** in the skirmish picker. Add the actual design and choose its **Battle miniature**. The local preference applies to copies of that design.
2. In **Miniature Workshop → 3D models**, search by chassis or code. **Compare current map** shows the board asset next to the studio model. **Fitted equipment** shows the selected design’s hardware on a separate frame. **Internals** includes ammunition, PPC capacitors and laser insulators.
3. In a local battle, Tabletop and Orbit use the same board mesh. A fixed miniature retains its sculpted weapons. The unit record controls combat. Appearance choices have no effect on battle value, firing arcs, movement or damage.

## Files for the coordinator

The deployment directory was `public/miniatures`. Preserve the complete directory with the matching [converter and source recipes](../../scripts/miniatures/README.md), package dependencies, [catalog and loader](../../src/components/gameplay/miniatureAssets/), [Workshop](../../src/components/gameplay/miniatureWorkshop/), [battle provider](../../src/components/gameplay/battleMiniatures/), pickers, Tabletop and Orbit integrations, tests and OpenSpec changes. The client imports the manifest at build time and requests meshes on demand. Keep original STLs out of the public directory. These worktree edits include untracked files. No commit, merge or deployment is part of this review.

The following packages and evidence lived in a gitignored local delivery directory, `expanded-game-assets`. Its delivery record, `evidence/delivery.json`, included all three SHA-256 values. The game ZIP needs the matching application code. Extract it before opening the offline pages.

| Package                                                            | Contents                                                                                                  |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Game assets, `MekStation-miniatures.zip`                           | 1,220 GLBs, 610 previews, manifest, offline viewers, CSVs, credits, checklist and checksums               |
| Artist source files, `MekStation-miniature-sources.zip`            | 646 original STLs including 62 components, 28 assembled STLs, recipes, transforms, provenance and credits |
| Fitted equipment kit, `equipment-kit/MekStation-equipment-kit.zip` | 328 GLBs covering 164 styles at board and fine detail, with mappings for 448 equipment ID and name pairs  |

The offline gallery, `model-library.html`, finds artist files. For rotation and inspection, the body inspector, `body-inspector/body-inspector.html`, reads the extracted `public/miniatures` folder. It requires WebGL and browser SHA-256 support. The equipment viewer, `equipment-library.html`, contains all the equipment GLBs. Drag either part, change detail, select **Fit each part** to enlarge small items, or use **Save GLB** to extract a module. Equipment meshes have a common mounting plane. The artist models have no interchangeable sockets.

## How the variants differ

[Automatic selection](../../src/components/gameplay/miniatureAssets/catalog.ts) checks the exact stock ID and compatible body, then uses the artist’s matching code or the reviewed default. An explicit local choice must belong to the same body. The 514 maker-code matches identify the stated variant. The hardware on each sculpt has not been independently verified against construction records.

- **Catapult** has distinct C1 and K2 sculpts. The C5 shares the C1 sculpt. Fitted places one LRM 15 on each C1 arm, a PPC on each K2 arm and an Arrow IV in the C5’s right torso.
- **Hatamoto-Kaeru HTM-35X** has the same adapted combat rows as the 35K. Its recorded LRT 15 torpedo racks have a separate housing in Fitted.
- **Hitotsume Kozo HKZ-1FM Mulan** shares the 1F’s combat rows. Fitted uses a large right-arm vibroblade in place of the 1F’s hatchet.
- **Atlas AS7-D** uses the supplied R3 model as a shared appearance. The artist’s listing does not establish an AS7-D loadout.

Of the 598 shared selections, 207 differ in combat rows and exterior equipment, two differ only in recorded exterior equipment, 12 match both comparisons and 377 have no maker code to compare. The local variant table, `variant-loadouts.csv`, compares unit records. The fitted weapons table, `fitted-weapons.csv`, covers 5,602 combat rows on assigned designs. The Workshop inventory, `workshop-mounts.csv`, covers 53,024 mounts across the stock catalog. Slots are zero-based. Tube tiles can represent groups, and more than one equipment ID can use the same style.

## Viewer permissions and measured limits

The [request boundary](../../src/components/gameplay/battleMiniatures/requests.ts) controls visibility, ownership and solo disclosure. A last-known contact supplies no permission. The hosted multiplayer surface does not opt into the local provider. An eligible custom unit uses its recorded snapshot. The local Fitted board can add tools, shields, sensors and jets only when a session manifest agrees with every nonempty disclosed weapon ID and location. [Recorded fittings](../../src/components/gameplay/battleMiniatures/recordedFittings.ts) project only names, locations and slot indexes. Losing proof withdraws extras. A failed optional load keeps the available weapons. A stock match can help place an already disclosed item. No additional stock item becomes authorized by a chassis match.

The local per-design report, `fitted-board.csv`, projects full local access for all 4,263 stock designs. It compares the family, subtype, size, rating, location, count and rear marker of exterior parts. It excludes mesh geometry, exact slot order and live session permissions. Its summary, `board-report/summary.json`, splits assigned and unassigned designs.

| Stock designs                     | Same visible profile | Differ only in jets | Other differences |
| --------------------------------- | -------------------: | ------------------: | ----------------: |
| 1,112 with a converted appearance |                  974 |                  81 |                57 |
| 3,151 without an appearance       |                2,573 |                 331 |               247 |
| All 4,263                         |                3,547 |                 412 |               304 |

The Workshop has 31,662 placed exterior mounts, including 8,557 jets. The local projection has 22,033 combat weapon mounts and 6,611 extras, including 5,972 jets. On assigned designs the board omits some equipment on 138 designs, with no extras absent from the Workshop and no omitted rear-facing mounts. Across unassigned designs, 13 have additional talons or salvage arms and one has a rear omission. An incomplete binding or empty roster can leave equipment out. Adjacent cells of identical tools can merge. The Customizer reads live editor mounts and may lack jets preserved only in stock source cells. The combat adapter skips some ancillary IDs, including TAG, which can still appear from authorized cells.

## Outstanding sources and terms

The local offline checklist, `checklist/model-checklist.html`, separates 581 missing body groups (`missing-models.csv`) covering 3,151 stock designs from 598 optional exact variants (`optional-variants.csv`). It retains 123 manual sources and 47 discovery leads. None is currently classified as ready for conversion. Notes and checkmarks can be exported locally.

Nine of the 18 classic study designs still lack a compatible converted body. They are Awesome AWS-8Q, BattleMaster BLR-1G, Griffin GRF-1N, Hunchback HBK-4G, King Crab KGC-0000, Phoenix Hawk PXH-1, Rifleman RFL-3N, Shadow Hawk SHD-2H and Wolverine WVR-6R. The 50-ton Rifleman prototype cannot stand in for the 60-ton RFL-3N.

Use these packages for local evaluation and integration. Preserve credits, source links, changes and license terms; the local `credits.csv` held them, and the [gallery manifest](../../public/miniatures/manifest.json) records the source of every appearance. There are 557 CC BY-NC-SA 4.0, 13 CC BY-NC 4.0, 28 CC BY 4.0, 11 CC BY-SA 3.0 and one CC0 1.0 appearance. For 380 UnrestedGuy appearances, the free creator posts were paired with corresponding Thingiverse releases by metadata. Cross-platform byte identity remains unverified. Source licenses do not establish publisher approval or clearance for commercial use or redistribution. Review design rights before any external release.

## Verification in this worktree

The logs named in this section were local files outside the repository.

- The rebuild (`tests/rebuild-610.log`) reproduced 610 models and the manifest. Miniature verification (`tests/followup-green.log`) decoded 1,220 GLBs, checked 610 previews and exercised 6,100 poses per view. The original asset comparison (`evidence/verified-delta.json`) preserved the prior assets.
- A focused Jest run (`tests/selection-and-map-verified.log`) passed 1,215 tests across 74 suites. Chromium (`tests/play-all-ten-final.log`) passed ten Customizer, Workshop, selection, fallback, Tabletop and Orbit scenarios. Offline Chromium (`tests/play-inspectors-packaged.log`) passed three viewer scenarios, including file rejection, mobile controls and exact downloads.
- The game archive check (`evidence/game-archive.json`) passed 34 fixture tests and a read-back of 1,848 entries. The source verifier (`evidence/source-archive.json`) reproduced all 28 assemblies from packaged parts. The equipment verifier (`equipment-kit/verification.json`) checked the current source ledger and stock mapping. Three.js (`equipment-readback/results.json`) parsed all 328 equipment files. A cross-package check (`check-delivery.py`) confirmed all live asset hashes, credits, recipes, source joins and all embedded equipment bytes.
- TypeScript and project checks (`tests/quality-and-spec-verified.log`) passed for the application and converter scripts. Agent invariants found zero violations across 11,510 files, strict existing asset validation found 606 of 606 files and both OpenSpec changes passed strict validation. Scoped formatting and lint (`tests/lint-scope-current.log`) found no errors. Default lint retained an existing line-count warning in the unit loader’s equipment resolver.
- These results are local. Development logs include a Workshop page-data warning and a React test update warning. No full project Jest, production build, hosted CI, live multiplayer, merge or release verification is claimed.

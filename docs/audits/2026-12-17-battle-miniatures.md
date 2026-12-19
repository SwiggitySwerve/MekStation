# Battle miniature conversion and integration, 17 December 2026

The local pack contains **179 selectable appearances for 503 of 4,263 stock BattleMech designs**. The 64 covered chassis include the supplied Atlas. Quick Game, the skirmish picker, the Miniature Workshop, Tabletop and Orbit use the same [stock assignments](../../public/miniatures/manifest.json). The pack is ready for local integration. Redistribution requires a separate rights review.

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md

@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md

**Later state, 19 December 2026.** The gallery grew to 610 appearances ([expansion audit](2026-12-17-battle-miniatures-expansion.md)), and git now keeps only the manifests while `npm run miniatures:fetch` downloads the model files ([19 December audit](2026-12-19-miniatures-ship.md)). The inventory, tables, archive, logs and captures this audit names were local review files outside the repository. They are named here as plain text.

## Starting point and scope

The earlier workshop built fitted studies and the board could draw a generic kit. The first board review found that small silhouettes, equipment and the direction indicator could overlap. The user then asked to base new models on actual STL files. The new pack uses mesh conversions. Fitted exteriors remain available for inspection, customization and fallback. The flat map is unchanged.

The local STL inventory records 21,958 filenames from 3,373 listings. Those rows include components, remixes, duplicate poses, inaccessible offers and unrelated matches. A filename does not establish access, provenance, permission or a complete model. The conversion review examined 502 descriptions and 75 creator archives in addition to the supplied Atlas. It excluded game extractions, unclear reuploads and unverified sources.

The local input register, `source-inputs.csv`, accounts for 279 local STL files. The converter used 179 bodies and two attachments. The other 98 are alternate print layouts or poses, separate parts, effects, difficult supports, props or incompatible designs. For example, the four-arm Hunchback has no reviewed stock equivalent. Each exclusion has a recorded reason.

## What the player gets

- Quick Game provides **Browse 3D models**. The skirmish picker offers **3D models only** and paginates the full result. Adding a design still loads its canonical record. **Battle miniature** changes the local appearance for copies of that design.
- The workshop's **3D models** filter exposes the stock choices, artist, source, terms and both GLB downloads. **Compare current map** uses the board mesh. **Fitted equipment**, mount inspection and internals use the actual fitted construction.
- The [catalog](../../src/components/gameplay/miniatureAssets/catalog.ts) checks the exact stock ID and body. Automatic selection matches the maker's variant code for 144 designs. The remaining 359 use a reviewed body of the same chassis and tonnage. A fixed sculpt can depict different armament even on a code match. Its visible hardware has no rules authority.
- Of the 18 original study designs (local table `classic-designs.csv`), Archer ARC-2R, Atlas AS7-D, Locust LCT-1V, Marauder MAD-3R, Thunderbolt TDR-5S and Warhammer WHM-6R have shared appearances. The 50-ton Rifleman predecessor cannot represent the 60-ton RFL-3N. The local stock table, `stock-designs.csv`, identifies all 3,760 designs keeping their prior rendering.
- Tabletop shades the board mesh on the CPU and traces the visible silhouette for input. Orbit uses the same geometry in Three.js. Both retain ground placement, side colors, heading, pose, selection and status. There are 158 articulated bodies with a torso bearing and 21 rigid quadrupeds. A rigid frame follows the base through a twist.

## Visibility and failure behavior

The [battle request boundary](../../src/components/gameplay/battleMiniatures/requests.ts) requires an authorized viewer, visible position and compatible identity. A name or a matching stock ID alone never grants equipment access. Hidden or last-known contacts cannot request the detailed model. Pending results lose eligibility when permissions change. Hosted and spectator views with no disclosed roster retain the existing presentation.

The interactive session's read-only `hasUnitWeaponRoster` and [store projection](../../src/stores/useGameplayStore.session.ts) preserve the distinction between absent and explicitly empty data. Of the covered stock profiles, 493 have adapted weapons and 10 produce empty lists. Those ten require an explicitly disclosed empty roster. Invalid or incompatible locations and custom snapshots do not qualify for a fixed print. Changes to the local appearance never enter the design, command stream, battle value, events, multiplayer protocol or replay.

The [loader](../../src/components/gameplay/miniatureAssets/load.ts) checks the selected same-origin bytes against the manifest and shares pending requests. A missing or corrupt asset leaves a playable fallback. The workshop permits retry and the board retries still-authorized failed requests when connectivity returns.

## Artifact and terms

The [conversion guide](../../scripts/miniatures/README.md) describes rebuilding from the [pinned source recipes](../../scripts/miniatures/sources.json). The supplied `BT_Atlas_R3_Sarna_net.stl` maps to `atlas-r3` from [RPG Fan's listing](https://www.printables.com/model/1554891-battletech-atlas-r3). Its input SHA-256 is `9138a55a2a9ac6e65413ed05146c4ddd8c398c19722996d263160fe88347a810`. The listing does not specify AS7-D.

The 538 deployment files total 425,136,474 bytes. Each appearance ships as a self-contained board GLB, studio GLB and WebP preview. The manifest SHA-256 is `d58c38081fc40289072fb9c174426bd3c241f418498bfc48930468c2cce6bbde`. The local ZIP, `MekStation-miniatures.zip`, is 279,136,621 bytes with SHA-256 `100454b92b325ff92aff0a3f18314e910a7824db718bf7b2c2fa021952e766fe`. It contains the deployment files, an offline gallery (`model-library.html`), five CSV tables, instructions and checksums. Raw prints stay outside the archive and public files. The gallery and archive are local review artifacts. The game needs the deployment files and matching code.

The local credits table, `credits.csv`, covers 18 artists and 73 source listings. Each adaptation retains its own terms in the manifest and GLB. There are 148 CC BY-NC-SA 4.0, six CC BY-NC 4.0, five CC BY-SA 3.0, 19 CC BY 4.0 and one CC0 1.0. In total, 154 restrict commercial use and 153 require share-alike. Preserve authors, changes, source links and license links. Review the underlying design rights and distribution channel separately before publication. No publisher or commercial authorization is implied.

## Evidence and limits

The local test logs and browser captures, outside the repository, describe this worktree on 17 December. They do not establish release or post-merge status.

| Check                                                                                                                | Observed result                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run miniatures:build -- --check` with the local inputs                                                          | Byte-identical regeneration of all 179 appearances and the manifest                                                                                    |
| `npm run miniatures:verify`                                                                                          | Both decoders read 358 GLBs. Checked 179 previews and 1,790 poses per renderer across six headings, both twists, prone and wrecked                     |
| Stock adapter and Quick Game review                                                                                  | All 4,263 IDs accounted for, including all 503 assignments                                                                                             |
| Focused unit tests                                                                                                   | 343 passed across 39 suites. A disabled hash check let same-size corruption through and failed the regression test. The restored implementation passed |
| Chromium, [model selection](../../e2e/miniature-assets.spec.ts) and [workshop](../../e2e/miniature-workshop.spec.ts) | Seven passed, including compact layouts, deliberate HTTP 503 recovery, mixed forces, quadrupeds and both map modes                                     |
| TypeScript, oxfmt, oxlint and architecture                                                                           | App and scripts type checks passed. Scoped formatting and lint passed. Agent invariants found zero violations in 11,436 files                          |
| Strict existing asset validation and OpenSpec                                                                        | 606 of 606 existing assets present. The separate miniature verifier covers the new pack. Strict change validation passed                               |
| Local archive and gallery                                                                                            | CRC, paths, SHA-256 and CSV joins checked for all 546 archive entries. Both galleries traversed 12 pages and resolved all 358 GLB links                |

Earlier failures covered conversion, paired bodies, joints, wrist and ankle cuts, empty-roster disclosure, picker pagination and reconnect. The pose check caught a lifted Shiro foot. Correcting the sole plane resolved it. The final browser run asserted actual map pixels, visible units and a painted studio frame after an earlier capture occurred before rendering. Development logs still include duplicate Yjs and large workshop page-data warnings. The combat adapter continues to skip some ancillary equipment IDs, including TAG. A mapped appearance does not certify equipment parity.

The engine coordinator owns final combined HUD, visibility and engine checks. Preserve the current map controls, movement privacy and both roster changes when combining work. Keep the manifest, deployable meshes, converter, dependency declaration and lockfile together. No production build, full Jest run, hosted CI, live multiplayer session, other browser, merge or release is claimed here.

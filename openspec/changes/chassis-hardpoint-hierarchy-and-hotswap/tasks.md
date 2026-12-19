The contract, the file ownership and the merge order are in [design.md](design.md). Each task names the requirement it implements and its owner. Each code task is test-first: record a red run before the change and a green run after, and kill one mutant that a weaker test would miss (AGENTS.md invariant 2). A ticked task names its evidence after "Done:". Only the architect or the coordinator ticks tasks, after the author reports.

## 1. Hierarchy core (WS1, hierarchy-dev). Requirements: Chassis Section Hierarchy, Chassis Hardpoint Tables, and the digest owner in Prepared Weapon Mount Assembly From Shared Parts

- [ ] 1.1 `miniatureAssets/surfaces.ts`: move `merge` and `surfaceDigest` from `scripts/miniatures/mounts/geometry.ts`; `surfaceDigest` on js-sha256, widening Uint16 indices and honouring `byteOffset`. `geometry.ts` re-exports both. Evidence: `miniatureAssets/__tests__/surfaces.test.ts` pins the hex against the old `node:crypto` output, on a fixture with a nonzero byte offset and with Uint16 and Uint32 indices; `mountLegSeat.test.ts` and `mountModules.test.ts` are unchanged and green.
- [ ] 1.2 `miniatureHierarchy/frames.ts`: move the frame math verbatim from `contract.ts`, with `contract.ts` re-exporting it; add `ISectionJoint` and `sectionToBody`. Evidence: frame tests showing bit-equal results before and after the move on the recipe rest frames; a three-level synthetic joint chain; `mountRecipes.test.ts` green.
- [ ] 1.3 `miniatureHierarchy/sectionHierarchy.ts`: the tree, the location map, `resolveOmittedSections`, `omittedSectionsForLocations`, `effectiveSection` and `omitSectionParts`. Evidence: the cascade table in design decision 2 as test cases, every scenario of Chassis Section Hierarchy, the same reference returned when nothing is omitted, and a mutant (dropping the shoulder from the side torso cascade) killed.
- [ ] 1.4 `miniatureHierarchy/hardpoints.ts` and `hardpointRegistry.ts`: the schema, `hardpointTableErrors`, `hardpointOmitted`, `createHardpointRegistry` (drop and log) and `proceduralHardpointTable`. Evidence: a valid table, each rejection rule, a duplicate chassis, the torso-hosted arm scenario, and the 12 procedural hardpoints for a recipe.

## 2. Runtime tagging and section loss (WS2, runtime-dev). Requirements: Section-Tagged Miniature Parts, Disclosed Section Loss On Battle Miniatures

- [ ] 2.1 Add `section` to `IMechPart` and `hardpointId` to `IEquippedPart`; add `miniatureWorkshop/sectionTags.ts`; wire it into `buildSculpture`, `buildEquippedModel` and `buildFittings`; preserve both fields through `boardScale`. Evidence: the coverage test across every biped recipe, with and without a loadout; a geometry-unchanged test; the left-arm weapon scenario. Before editing, search for committed fixtures or snapshots that serialize parts, and stop if any would change.
- [ ] 2.2 Add `IBattleRoster.destroyedLocations`, `IBodyRequest.sectionLoss` and `IDisplayModel.omitted`; apply the gate in `requestFor`; fill the producers in `mapEquipment.ts` and `SoloBattleBoard.tsx` after confirming their tokens come from the same `session.currentState`. Evidence: `requestsDisclosure.test.ts` cases for fog on (enemy), a solo opponent, a non-biped, center torso only and an own unit with a lost arm; `BattleMiniatures.test.tsx` and `NetworkedGameSurface.miniaturePrivacy.test.tsx` unchanged and green.
- [ ] 2.3 `battleMiniatures/omittedParts.ts` and its use in `BattleMiniatures.tsx`; the `sectionLoss` bypass in `loadBattleParts.ts`. Evidence: a reference-stability test across re-renders; a print or mount design with a destroyed leg requests no model file and draws procedural parts without leg sections; an intact design is unchanged.

## 3. Runtime assembly (WS2, runtime-dev). Requirements: Prepared Weapon Mount Assembly From Shared Parts, Prepared Weapon Mount Parts Delivery

- [ ] 3.1 Split `decode.ts` into `decodeSurfaces` and `partsFromSurfaces`, the latter copying before it normalises. Evidence: a synthetic test that its input is not mutated; a model-gated test that `decodeMiniature` deep-equals the composition for every installed GLB; a model-gated test that the bare surface digest of each body equals the pinned `body.prepared` surface identity.
- [ ] 3.2 `miniatureAssets/pieceLibrary.ts` (encode and decode). Evidence: a round trip; each decoder rejection rule; Uint16 and Uint32 widths.
- [ ] 3.3 `miniatureAssets/assembleMount.ts`. Evidence: synthetic tests for each `AssemblyCheck`, and a one-bit flip failing on the digest.
- [ ] 3.4 Additions to `pack.ts` (`IMountParts`, `IMountBodyFiles`, `mountPartFile`, `mountPartPath`, `mountPartsErrors`); catalog version 2 in `catalog.ts`; the assembled branch and bounded caches in `load.ts`; `ModelSource.tsx` hiding the download links. Evidence: catalog tests for version 1 unchanged and for each version 2 drop reason; a load test with two designs on one body (one request per file per level), plus an abort and a digest failure that draw nothing; a ModelSource test.

## 4. Pipeline (WS3, pipeline-dev). Requirements: Chassis Hardpoint Tables, Prepared Weapon Mount Parts Delivery, Assembled Prepared Mount Verification

- [ ] 4.1 `assemble.ts` exposes keyed placed pieces; `build.ts --parts <stagingDir>` writes bare bodies, libraries and manifest version 2, asserts that a repeated key has identical bytes and refuses the label `bare`. Evidence: builder unit tests on a synthetic recipe; `mountRecipes.test.ts` green; the committed manifest unchanged.
- [ ] 4.2 `hardpoints.ts`, `seatSections.json`, the generated `preparedHardpoints.json`, `preparedHardpointRegistry.ts` and the `miniatures:hardpoints` script with `--check`. Evidence: the check passes; a missing seat section fails and names it; the Wasp `right-elbow` scenario; the registry drops nothing.
- [ ] 4.3 Fetch version 2 (`manifests.ts`, `bundle.ts`, `types.ts`, `cleanup.ts`, `output.ts`) and `modelFiles.test-support.ts`. Evidence: `fetchPlan.test.ts` and `fetchPack.test.ts` with version 2 fixtures, `safeTarget` rejecting an unknown kind, and assembled mounts listing body and library members.
- [ ] 4.4 Make `verify.ts` assemble mounts. Evidence: a verifier log with body, library, mount and level counts; a deliberately broken library that fails; zero mounts failing.
- [ ] 4.5 `scripts/miniatures/__tests__/mountParts.test.ts`, the parity test, plus a `config/jest/test-durations.json` weight. Evidence: 84/84 green with the models fetched (`MEKSTATION_REQUIRE_MODELS=1`, under Node 22), and the three negative controls failing with design, level and check named.

## 5. Integration and checks

- [ ] 5.1 Merge in order WS1, WS2, then WS3 (each through `git fetch origin` and `git merge origin/main`); run `npm run qc:agent-invariants`, `npm run openspec:validate` and the targeted Jest suites with `--maxWorkers=3`. Evidence: the logs, each suite with a nonzero test count.
- [ ] 5.2 Browser check under `e2e/TESTING_CHECKLIST.md`: an own unit with a destroyed arm and an intact mounted unit, in Tabletop and Orbit, on a production build with the pack fetched; the existing nightly mount specs green. Evidence: captures and the Playwright report.
- [ ] 5.3 Record advisory timings for a cold and a warm assembly. Evidence: a measurement log. The numbers gate nothing.

## 6. Rulings and archive

- [x] 6.1 Coordinator's dated ruling on assembling the nine pilot appearances (design decision 10) and on hiding the downloads (decision 9). Done: ruled on 19 December 2026 (swarm board message 14): assemble all 42, and hide the downloads. Both are recorded in design.md decisions 9 and 10, and in the MODIFIED deltas of `specs/unit-sprite-system/spec.md`.
- [ ] 6.2 Archive in the order `render-battle-miniatures`, `roll-out-prepared-weapon-mounts`, then this change, so that the MODIFIED deltas apply to canonical text. Evidence: strict validation and the archive logs.
- [ ] 6.3 Pack-3 and the pin move happen only with the owner's word, in a separate step. Evidence: the owner's dated approval.

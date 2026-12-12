# Can I trust the unit I bring into a game?

Evidence for the campaign-first rework, 12 December 2026. The [Phase 2 tasks](../../openspec/changes/verify-shared-unit-calculations/tasks.md) cover shared calculations. The earlier worktree observations below include separate campaign changes outside this release.

I want to bring a unit into a campaign, fight a battle and come back to the right roster. An untouched save should preserve the design. A damaged campaign unit should carry that damage without changing its template. The same rules should explain the numbers in the editor, on the sheet and in play.

## What to isolate first

The app already has a common entry for many units. At d5b4184e8, `src/engine/adapters/CompendiumAdapter.ts:102` adapts unit data for callers including multiplayer (`src/lib/multiplayer/server/matchUnitBootstrap.ts:246`) and simulation (`src/simulation/runner/SimulationRunner.nativeUnits.ts:53`). The session projects combat inputs into the starting event in `src/engine/InteractiveSession.setup.ts:104`. Check what survives each step before replacing these boundaries.

Compare an untouched Locust LCT-1L with an unaffected control, from the design through a campaign assignment, save, reopen and launch. Inspect equipment identity, placement, mobility and BV terms even when totals agree. If launch inputs differ, trace the first changed field. If they agree, compare the same terrain move under the same conditions. Check damage and pilot attribution on return to the roster. Avoid any fix keyed to the model name.

## Evidence and limits

The remote main branch and local origin/main matched at d5b4184e8 during this assessment. Code references below refer to that remote commit. The measured data comes from preserved runs on other commits. The interval from e6d1e6126 to d5b4184e8 changed CI and test selection. There was no fresh gameplay run.

I verified the nine file hashes in the existing family comparison, joined captures by source path and SHA-256, and checked original load against the before-save result. A separate source check at 23277629f found 9,815 matching totals with no listed term differences. The historical construction comparison at 6835fd303 lacks local totals for five families covering 4,108 units. Missing results are unknown. The real application comparison at e6d1e6126 covers BattleMechs only.

| Cumulative diagnostic on the same 4,263 BattleMechs | Remain | Newly excluded |
| --------------------------------------------------- | -----: | -------------: |
| Loaded BV equals reference                          |  4,259 |              4 |
| Also match used weight in tons                      |  3,141 |          1,118 |
| Also agree on valid or invalid                      |  3,140 |              1 |
| Also match BV after an unedited save and reopen     |  2,976 |            164 |

This order assigns each design to its first failed check. It does not determine which code caused the error. Of the 938 reopened BV discrepancies, 773 also had weight discrepancies. Counting each list as separate work double-counts those designs. The diagnostic is deliberately narrower than full construction or gameplay accuracy. An incorrect component, changed equipment identity or unavailable launch path can pass all four checks.

Allowing 1% inclusive error against the reference at both BV readings and used weight, while still requiring legality agreement, gives 3,003. This is a sensitivity calculation, not a proposed release standard. A deterministic 100-design spot check using seed 3615 on sorted unit IDs found 100 matching load BVs, 80 matching reopened BVs and 76 matching used weights. The figures above use every row.

### Small set of cases that distinguish different failures

| Unit                         | Observed in saved captures                                                        | Question for the next run                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Locust LCT-1L                | 474 to 432 BV. Weight stayed 20 t. Speed factor fell from 2.16 to 1.89.           | Does an untouched design still have the same mobility equipment and legal moves?                     |
| Javelin JVN-10U              | 594 BV, 30 t, application valid, reference invalid.                               | Which rule leads to the disagreement?                                                                |
| Merlin C                     | Same total, changed calculation terms.                                            | Is the changed contribution reproducible on a fresh load and on the sheet?                           |
| Avatar AV1-OJ and Crossbow C | Both changed silently by less than 1% on save.                                    | Do model-independent corrections preserve both the displayed result and stored meaning?              |
| Caesar CES-5D                | Isolated Avatar correction lowered reopened BV from 2,430 to 2,423 against 3,123. | Is a previously compensating error being exposed? Preserve the candidate and isolate mobility first. |

The Crossbow candidate improved ten rows, with four newly exact and no larger absolute BV discrepancies in the saved comparison. The Avatar candidate improved four and worsened one. Neither is a verified merged fix. Of 938 reopen differences, 634 involve changed speed factors. Another 1,342 exact designs also lost mobility cells in the raw representation. Use those as controls. A missing cell alone does not prove a broken design.

### Engine evidence

At d5b4184e8, see `src/engine/InteractiveSession.actions.movement.ts:262–282`, `src/engine/InteractiveSession.ai.ts:197–219` and `src/engine/GameEngine.phases.ts:183–205`. The player supplies distance. The latter two rebuild a path and omit distance. The separate simulation path in `src/simulation/runner/phases/movementCommit.ts:78–131` supplies its own distance to state and event. `src/utils/gameplay/gameEvents/movementDeclared.ts:119` includes distance only when supplied. Both `src/utils/gameplay/gameState/actionLocking.ts:77` and `src/simulation/runner/SimulationRunnerState.ts:382` fall back to movement points. This is a verified code difference. Its frequency in player games is unknown.

Reuse `src/engine/__tests__/InteractiveSession.movement.hexesMoved.test.ts:163,203,220,340` for a detour, woods and turning, turning in place, and an old recording. Test route selection as well as the final distance. MegaMek 48fcb2f64, `MoveStep.java:575–580` resets distance on a change of travel direction before incrementing. `TurnStep.java:76–96` includes family-specific turning costs. Do not assume summing every path segment is correct for mixed directions. Establish whether this is supported before changing anything. Weight reference is `TestEntity.java:1011–1032` at the same pin. Exported reference rows 3836, 3987 and 7262 record the Javelin, Locust and Merlin respectively. mm-data pin 50f7efef.

## Construction findings during the rules review

At `d5b4184e8` the Quad specs disagreed with one another and with the location table. MegaMek `48fcb2f64`, `QuadMek.java:72,88–96,376–377`, `Mek.java:407–415` and `QuadVee.java:58` give 66 total slots with six per leg. The app's `src/types/construction/CriticalSlotAllocation.ts:56–94` agrees per location. The standalone constant 78 is unsafe as a universal total. Test the seventh slot in a single leg even when other locations are empty.

The BattleMech weight budget keeps the existing warning for unused tonnage. All 4,263 MTF entries in the pinned reference settings disable rejection for that alone. See MegaMek `48fcb2f64`, `TestMek.java:1814–1821` and `TestEntity.java:1064,1078–1094`. The two registered weight and slot validators at `src/services/validation/rules/mech/MechCategoryRules.ts:236–282` return empty results. Their tests explicitly call them placeholders. Check enforcement at the actual save and launch boundaries before inferring what players can do.

The vehicle and infantry specs now point to the BV owner. At `src/services/units/handlers/VehicleUnitHandler.ts:433–447` and `SupportVehicleUnitHandler.ts:493–505` the handlers still estimate BV from armor and movement. `InfantryUnitHandler.ts:344–354` already calls the infantry calculator. Trace which results reach the campaign before choosing a fix. The shared formulas still need independent verification.

## Campaign findings during the rules review

The delivery calculation uses integer division (MekHQ `e7adc2c6f`, `Campaign.java:5641–5656`). Trait adjustments add before rounding (`Person.java:6671–6693` at the same revision). Two examples had disagreed with the executable rules. The comment in `src/lib/campaign/progression/skillCostTraits.ts:53–84` still describes multiplication. Use the calculation at lines 89–121 and the combined-trait tests to check the actual result.

The day pipeline places maintenance in UNITS (`src/lib/campaign/dayPipeline.ts:39–60`). The built-in registry includes repair processing. The registration and effects of a separate scheduled maintenance check remain unverified. Test a due date and the following day with an eligible unit before counting it as implemented.

The shelved `enable-saved-custom-unit-combat` change targets two older mission requirement names. Its text also differs on catalog admission and fast-forward. Compare the live launch paths before reusing any of it. Renaming the headings alone could overwrite newer requirements when archived.

## Checks on the shortened rules

Against d5b4184e8, the 98 edited specs fell from 364,976 to 277,492 words. All 3,162 requirement headings across 226 specs remain by count. Three were renamed to describe the MRM roll and airborne movement preview. Eleven scenario titles changed and four duplicate BV scenarios were consolidated. All 89 checked navigation and new rule links resolve. No new missing requirement targets appeared in active changes. Sixteen were already missing, including twelve BV targets, two mission targets and two GM intervention targets.

Strict OpenSpec validation passed 247 items. Purpose lint and the OpenSpec CI contract check passed. Strict terminology still reports 16 errors and one warning in seven untouched files covering vehicle, serialization and unit parity changes and the customizer's “Tech Level” label. Changing old headings or UI labels needs a separate decision on their owners.

The 81 pilot skill multipliers matched MegaMek 48fcb2f64, `BVCalculator.java:1286–1295`. Three movement assertions and four heat cases passed against `src/utils/construction/battleValueMovement.ts:17–55` and `battleValueHeatTracking.ts:113–129`. The written 10 MP example now gives 1.63. At heat allowance 9 and weapon heats 6, 4, 2, the first two count in full and only the last is halved. See `BVCalculator.java:889–895,1128–1137`, `HeatTrackingBVCalculator.java:111–141` and `MekBVCalculator.java:571–579` at that revision.

Independent review checked the four reproductions against their outputs and sampled about a dozen high-risk specs in depth. It flagged the weight severity conflict, jump heat wording and biped slot count. The follow-up also checked XXL side slots and automatic Clan CASE against the pinned sources. Eight focused suites passed 186 tests on weight, slots, heat, save losses, validation and award migration. Review did not cover every rule or verify every printed page.

### Where the app and reference differ

These are direct TypeScript function checks at d5b4184e8 using Node with `tsx/cjs`. The comparison uses MegaMek 48fcb2f64. The results establish what those functions do. Their effect on a complete campaign remains untested.

- For a five-hex charge on dry ground, a 65-ton BattleMech dealt 28 instead of 26. Death from Above dealt 21 instead of 20. Both matched at 60 and 70 tons and failed at 75. Check rounding in `src/utils/gameplay/physicalAttacks/damage.ts:257–310` against `TWRulesPhysical.java:257–266` and `DfaAttackAction.java:85–103`. Check grouping of the attacker's leg damage separately against `TWGameManager.java:17199–17205`.
- All 220 cluster table entries for sizes 1–20 matched. On a roll of 7, sizes 25, 30 and 40 all gave 12 hits instead of 16, 18 and 24. See `src/utils/gameplay/clusterWeapons/hitTable.ts:14,273–300` and `Compute.java:164–195`. Check whether callers split large racks before this lookup.
- The hull-down helper gave +2 with and without cover. The reference requires cover for a BattleMech. Verify the combined modifier at the call site. See `src/utils/gameplay/toHit/environmentModifiers.ts:50–62` and `ComputeTerrainMods.java:283–307`.
- The missile helper returned −1 for MRM and −4 for Low Profile alone. Its combination logic also adds Artemis and Narc. Check the selected rules profile, glancing hits and guidance eligibility at `src/utils/gameplay/specialWeaponMechanics/missileMechanics.ts:219–229,315–345` against `TWRulesWeapons.java:113–118`, `CoreRulesWeapons.java:122–127`, `WeaponHandler.java:2345–2346,2445–2449` and `LRMHandler.java:248–342`.
- At heat 29 the app gives ammunition target 8. At 30 it gives infinity. The session and simulation bypass the roll at infinity. Under the standard scale, a roll of 8 still succeeds at 30 even though shutdown is automatic. See `src/constants/heat.ts:160–170`, `src/utils/gameplay/gameSessionHeat.effects.ts:169–204`, `src/simulation/runner/phases/heatAmmoExplosions.ts:188–204` and `HeatResolver.java:804–842`. A changed dice draw can alter every later result. Keep the existing recordings intact.

The focused campaign, combat, movement, scenario, heat and recovery suites passed 1,252 tests in five runs (193, 564, 71, 291 and 133). Those tests exercise existing behavior. Use independent examples for corrections before treating the tests as proof of the written rules.

## Campaign trace at d5b4184e8

The next deployment is the strongest check. Put two copies of the same design in one force with different pilots. Damage just one, end the battle, close the app and deploy both again. Compare the starting armor at each location with the stored condition under each roster ID. Neither the other copy nor the design should change. Run with a new encounter first, then repeat with an existing encounter.

1. **Admission.** The readiness test accepts a unit with 29 of 30 center torso armor as damaged and risky. A separate blocker such as a repair can still prevent launch. The encounter checks readiness, then may reuse an existing scenario. See `src/lib/campaign/readiness/__tests__/selectUnitReadiness.test.ts:126–136` and `src/lib/campaign/encounter/materializeCampaignMissionEncounter.ts:157–202`.
2. **Launch.** The force carries design, pilot and roster references. The page passes design, side and skills to the adapter. The roster ID goes into a separate mapping keyed by side, position and design. No location damage passes through those arguments. The [deployment check](#next-deployment) found full armor in both the adapted unit and the first session state. See `src/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits.ts:5–26` and `src/components/gameplay/pages/preBattleSessionBuilder.ts:94–134,184–194,214–258`.
3. **Return.** Manual and automatic battles publish separately. Both need the mapping saved at launch. The queue checks pending and processed match IDs. Unit writes use the roster mapping, while pilot updates look up `pilotRef` or fall back to the battle unit ID. Test a missing pilot reference and ambiguous identical designs separately. Confirm that unresolved damage is quarantined and the wrong pilot never receives credit. See `src/components/gameplay/pages/preBattle/usePreBattleLaunch.ts:250–295`, `src/engine/InteractiveSession.lifecycle.ts:145–175`, `src/stores/campaign/useCampaignStore.outcomes.ts:40–82`, `src/lib/campaign/battleUnitManifest.ts:131–166,243–288` and `src/lib/campaign/processors/postBattleProcessor.deltas.ts:82–130`.
4. **Interrupted retry.** The roster saves the updated pilot before the campaign store saves the processed battle ID. The [retry check](#interrupted-outcome-application) reproduced duplicate credit in that interval. Failing only the later explicit campaign save misses it. See `src/lib/campaign/processors/postBattleProcessor.helpers.ts:138–164`, `postBattleProcessor.ts:196,262–265`, `src/stores/campaign/useCampaignRosterStore.ts:148–160,308–329`, `useCampaignStore.outcomes.ts:188–228` and `useCampaignStore.ts:107–131`.

Nine existing suites passed 104 tests covering readiness, encounter creation, both pre-battle builders, manifest claims, enqueue, queue persistence, failed commits and campaign serialization. These controls do not prove the two-deployment or interrupted-retry scenarios.

## Seven unit families at d5b4184e8

The campaign catalog, battle selector and calculator for full-health values accept different inputs. One example per family went through all three checks. Counts describe the indexes, not successful loads.

| Family       | Indexed | Example ID                                   | Campaign catalog | Battle family check | Armor / structure locations returned |
| ------------ | ------: | -------------------------------------------- | ---------------- | ------------------- | ------------------------------------ |
| BattleMech   |   4,263 | `locust-lct-1l`                              | Allowed          | Allowed             | 11 / 8                               |
| Vehicle      |   1,444 | `manticore-heavy-tank`                       | Refused          | Allowed             | 5 / 5                                |
| Aerospace    |     620 | `sparrowhawk-spr-h5`                         | Refused          | Allowed             | 4 / 1                                |
| Capital      |     394 | `leopard-2537`                               | Refused          | Refused             | 0 / 8                                |
| Battle armor |   1,188 | `elemental-battle-armor-fire-[ap-gauss]sqd5` | Refused          | Refused             | 0 / 8                                |
| Infantry     |   1,820 | `bandit-motorized-point-rifle`               | Refused          | Refused             | 0 / 8                                |
| ProtoMech    |      86 | `minotaur`                                   | Refused          | Refused             | 0 / 8                                |

**How to reproduce.** Use Node with `tsx/cjs` and serve catalog fetches from the matching files under `public/data/units`. Use the real GET handler in `src/pages/api/units.ts:131–195` with an empty query and an empty custom list for `fetchCanonicalCatalogSnapshot`. For each ID use `formatUnitReference(id, family)`, then call `admitRosterUnitSource` with canonical source, `assertSkirmishUnitReference` and `resolveUnitMaxState` independently. The default request returned 4,263 entries. Each of the six rejected references returned `canonical_ref_missing`. The counts above come from the seven local indexes. The family defaults to BattleMechs in `src/types/unit/UnitIndex.ts:66–70`. See `src/lib/campaign/readiness/canonicalCatalogAdmission.ts:111–133,155–173` and `src/utils/gameplay/preBattleSessionBuilder.ts:23–37`.

**What goes wrong.** All four examples refused by the battle family check still received a head, three torso sections, two arms and two legs from the separate calculator. The infantry example had no tonnage and became 50 tons with zero walk MP. See `src/lib/campaign/maxState/unitMaxStateResolver.ts:67–96` and `src/engine/adapters/CompendiumAdapter.ts:102–138,227–254`. Existing maxima can persist. Check old records on copies before trusting them. These calls bypassed roster selection. They do not prove those units can enter a campaign or fight.

**What to reuse.** The MTF and BLK readers in `src/services/units/importMTFDefinition.ts:10–38` and `importBLKDefinition.ts:48–106,251–261` call the shared definition loader. BLK excludes capital units. Parsing alone proves neither save nor combat support. Saved combat snapshots accept biped BattleMechs, vehicles and aerospace (`src/types/contracts/CustomCombatSnapshot.ts:98–99,158–192`). Reopening each family in a real battle remains unverified. Check location identity on return. The readiness helper tests `CT` while the Locust adapter emits `center_torso`. The roster also considers damage, maxima and flags (`src/types/campaign/UnitCombatState.ts:130–135` and `RosterUnitProjection.ts:143–180`).

## Records to reconcile before cutover

Keep each original until a copy can be restored and continued. Identify records by source, campaign, instance and design version as applicable. Report conflicts before selecting a survivor. No player data was inspected or converted.

| Records                        | Evidence and conversion decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Designs and versions           | Preserve SQLite `custom_units` and `unit_versions` plus IndexedDB `mekstation` v5 custom units. Library saves call the API, card clones write locally. The campaign list prefers server IDs on collision, and combat reads the API. Compare contents before merging any duplicate ID. See `src/components/customizer/tabs/unitLibrarySave.ts:214`, `src/components/unit-card/useUnitCardActions.ts:157`, `src/services/units/listCampaignSavedDesigns.ts:18–44` and `src/engine/adapters/CompendiumAdapter.ts:227–259`.        |
| Pilots and instances           | Keep pilot history, abilities, awards, battle records and each campaign instance with its design version. Reconcile the browser roster v3 separately. IndexedDB declares pilot and instance stores. Live writers for those three stores remain unconfirmed. Inventory their contents before retirement. See `src/services/persistence/SQLiteService.migrations.ts:76–228,265–337`, `IndexedDBService.ts:16–31,110–118` and `src/stores/campaign/useCampaignRosterStore.ts:308–345`.                                            |
| Browser equipment and metadata | Copy IndexedDB `custom-formulas` by equipment ID and verify each referenced formula before converting dependent designs. Preserve `unit-metadata` until its keys and contents are accounted for. Only its declaration and store creation were found. See `src/services/equipment/FormulaRegistry.ts:184–213` and `src/services/persistence/IndexedDBService.ts:22–30,104–105`.                                                                                                                                                 |
| Browser awards                 | The current `mekstation-awards` v2 store persists an empty object. Rebuild from pilot vault awards and battle records. Inspect older blobs on copies before migration, which clears them. See `src/stores/useAwardStore.ts:42–52,100–104`.                                                                                                                                                                                                                                                                                     |
| Campaigns and drafts           | Migrate the campaign envelope through schema 2. Keep the write counter separate. Include browser-only campaigns, `campaign-store`, per-campaign records, pending writes, roster, unsaved unit drafts and quarantined legacy damage. Compare pending and processed outcomes by match ID. See `src/lib/campaign/persistence/campaignMigration.ts:25–60` and `src/stores/campaign/useCampaignStore.persistence.ts:461–478`.                                                                                                       |
| Battles and replay             | Retain server match logs, authority baselines, session links, outcome inbox, journal events, branches, corrections and ordering. Preserve browser `mekstation-match-log` v3 events, matches and pending publications. It can be the only recovery source for a local battle. Capture before expiry. Require exact seeded continuation on converted active matches. Rebuild derived views only after comparison. See `src/lib/p2p/matchLogStorageSchema.ts:3–15` and `src/engine/InteractiveSession.ts:845–862`.                |
| Multiplayer and exports        | Preserve grants, host IDs, seat and device links, delivery cursors, private records and audit history together. Verify access after restore. Test older vault exports separately. A design export cannot establish campaign recovery. Preserve simulation recordings separately from live match history.                                                                                                                                                                                                                       |
| Backup coverage                | Packaged Electron points SQLite and backup at the same user data directory (`desktop/electron/main.window.ts:219–234`, `desktop/electron/main.services.ts:78–80`). The version check accepts older or equal versions and skips comparison if either version is absent. Newer or unreadable recorded versions fail when both are present (`desktop/services/local/BackupService.ts:458–469`). Check the actual server database path independently. Browser storage backup and a complete restore across stores remain unproved. |

Twelve additional suites passed 96 tests across import, selection, custom combat, migrations, saved designs, match logs and recovery. Together with the nine campaign suites above, wave 0.2 passed 200 tests. For the restore rehearsal use one versioned design, two differently damaged instances, one completed battle and one suspended battle. Compare identities, history, next action and retry effects after restore.

## Reproductions at d5b4184e8

The save receipt records the revision. The other probes ran in the same checkout with documentation changes only. Their original logs do not independently record a commit.

### Unedited save

Run `node scripts/runtime-roundtrip/run.mjs --out <fresh-directory> --units locust-lct-1l,commando-com-2d --sequential --shards 1` with the committed reference. Two invocations produced identical rows (SHA-256 `26a9f579b378e85afbeea428661bbe2cab516932c8f3a4bdf625382318317fca`). This exercised the library serializer, temporary SQLite storage, cold reload and status calculation.

The Locust lost six Triple Strength Myomer slots, positions 0–2 in both side torsos. The status display still showed 8/12/0 movement, 20 tons and a valid design. The BV calculation changed from 9/14 to 8/12 movement, 2.16 to 1.89 speed factor and 30 to 20 weight bonus. BV fell from 474 to 432. **The save required confirmation** for the loss. The Commando retained BV 541, 25 tons and 6/9/0 movement with no lost cells or confirmation.

The Commando controls for equipment and BV only. The raw comparison flagged 11 missing armor paths and a changed era on **both** designs. Across four temporary SQLite databases, `extractArmor` recovered all 11 original values from renamed keys and found five additional zero-valued leg locations per design. The stored years were unchanged. `findEra` interpreted both forms as Age of War for 2486 and Late Succession Wars for 3030. Compare normalized values and separately account for extra locations and original source labels during conversion. See `src/engine/adapters/CompendiumAdapter.armor.ts:3–30` and `src/services/units/EnumParserRegistry.ts:394–404`.

The Locust source lists Triple Strength Myomer in critical slots only. The editor reads `movement.enhancements` and writes that list from its selected enhancement (`src/services/units/unitLoaderService/movementConfiguration.ts:42–56`, `src/utils/serialization/CustomUnitSerializer.ts:338`). Preserve installed equipment identity and location independently of the editor's controls. Verify the full calculation path before changing it.

### Movement and replay

Start a 5/8/3 BattleMech at (−2,5) facing north and run to (−2,1). The probe supplied the destination and facing to both bots and simulated player input. It exercised the actual movement phases, state and replay. The modifier came from the targeting calculation before any dice roll.

- With no terrain or turn, every mode recorded four hexes in state and gave +1.
- Finish northwest instead. The player with an explicit path and simulation recorded four hexes and +1. Interactive AI and complete-game movement recorded five and +2. The destination-only player paid four movement points instead of five. The reachable projection sets the cost and only a supplied path replaces it in `src/utils/gameplay/movement/commitValidation.ts:207–222,270–280`.
- Add depth-one water at (−2,3) and (−2,2). Every path entered the same five hexes at cost eight. Player and simulation gave +2. Both AI paths omitted distance, so state used eight and gave +3. MegaMek 48fcb2f64, `Compute.java:3123–3145`, gives +2 for five hexes. The route had no direction reversal.

All 15 recorded variants reproduced their own distance and modifier on replay. Preserve old recordings and require explicit distance on new events. This test did not exercise a whole automated game or natural bot selection.

### Next deployment

Using a synthetic campaign, apply one armor loss to Locust A through `applyUnitDelta` and leave identical Locust B intact. Pass both through readiness, encounter creation, `buildPreparedBattleData` and `GameEngine.createInteractiveSession` with seed 3615. Repeat after a campaign JSON round trip, with reversed slots and by reusing the encounter.

In all four cases the roster identified A as risky with **9 of 10** center torso armor. Both units started at 10 and replayed at 10. The pilot and roster mappings were correct. The repaired control was eligible at 10 and the destroyed control could not deploy. The mismatch already existed in the adapted units. The serializer preserved the damage (`src/stores/campaign/useCampaignStore.persistence.ts:316–319,418–421`). The assignment carried IDs only (`src/lib/campaign/encounter/materializeCampaignMissionEncounter.rest.ts:94–105`), and the session seeded armor from the adapted design (`src/engine/InteractiveSession.setup.ts:192–214`).

The adapter already accepts `initialDamage`, but it subtracts armor **lost**. The campaign stores armor **remaining**. Passing the stored 9 directly would leave 1 of 10. The page supplies neither value. See `src/engine/adapters/CompendiumAdapter.ts:115–131`, `CompendiumAdapter.armor.ts:32–41` and `src/components/gameplay/pages/preBattleSessionBuilder.ts:121–128`.

The probe used local catalog files, simulated force and encounter HTTP responses, and real campaign serialization, readiness, session and replay functions. It supplied an outcome delta directly. Browser storage, actual network persistence and the full preceding battle remain outside this result.

### Interrupted outcome application

In the single-player retry test, save a pending battle with a roster mapping, two kills and one pilot wound. Capture browser storage after the roster update and immediately before the first campaign update. Restore that copy, retry, reload and retry again. Run once with the outstanding pilot request lost and once with it delivered.

The uninterrupted control ended with 3 XP, one mission, two kills, one wound and seven days of recovery. **Both interrupted runs ended with 6 XP, two missions, four kills, two wounds and 14 days of recovery.** Campaign XP also doubled. Each final state had one processed battle, one server battle record, one prestige entry and one payment of 1,000. The unit retained 20 center torso armor and 10 structure. A further retry returned false and changed nothing. The observed campaign fields matched the control except for the time the prestige entry was written.

The test used the production stores, processor and pilot API handlers with simulated browser storage and in-memory SQLite. It restored the stores in the same process. It did not simulate a browser restart with server reconciliation, co-op or the separate day-advance rollback. No pilot qualified for an award. Those cases remain open. Check exactly-once pilot effects against the campaign, battle and pilot identities before cutover.

## Limits on interpretation

Use missing, zero and positive movement values as distinct inputs. A missing comparison for infantry or capital units gives no evidence about how they actually play. Confirm eligibility before interpreting launch failures. The aerospace specification explicitly excludes capital construction. Record the gap when mapping family coverage.

Compare rule outputs to independent expectations before testing replay. A wrong result can replay perfectly. Preserve historical outcomes in conversion tests and check that continuing from a saved battle produces the same next result as uninterrupted play under the new rules.

### Reference methods and scope

- [SQLite testing](https://www.sqlite.org/testing.html) and [fast-check model-based testing](https://fast-check.dev/docs/advanced/model-based-testing/) inform comparisons against an independent result and short repeatable command sequences.
- [Event sourcing](https://martinfowler.com/eaaDev/EventSourcing.html) distinguishes reconstruction from correctness. [Playwright](https://playwright.dev/docs/best-practices) supports checking visible behavior.
- [React state structure](https://react.dev/learn/choosing-the-state-structure) informs removal of redundant derived state. Historical observations and independent campaign instances still have a reason to exist.
- [TypeScript narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html) supports checking a finite set of explicit cases. [Usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) inform error prevention and visible feedback. No UI usability claim was tested.

The initial assessment used project message history, selected local transcripts, source, captures and public references. It did not cover every historical tool event, private note, PR comment or external discussion. The later rules review added the focused checks above. Phase 0 used no interactive browser session and changed no product code or test criteria.

## Phase 1 preservation checks

These results apply to the uncommitted changes on top of d5b4184e8. The two focused runs below overlap. Both used the runtime round-trip script, the local catalog and fresh editor loads. Neither covered the entire catalog.

| Selection                                                         | Equal BV before and after | Designs with lost cells or changed, added or lost loaded mounts | BV equal to the run's Java reference before and after |
| ----------------------------------------------------------------- | ------------------------: | --------------------------------------------------------------: | ----------------------------------------------------: |
| All 144 designs with Triple Strength Myomer plus Commando COM-2D  |                   145/145 |                                                               0 |                                               144/145 |
| All 37 BattleMechs with a machine gun array in the equipment list |                     37/37 |                                                               0 |                                                 37/37 |

The Locust kept BV 474 and all six myomer cells. The Commando kept 541. Of the 144 myomer designs, 134 load as an editable enhancement and ten keep both myomer and Supercharger placements read-only. Aquagladius AQS-5 MAM scored 1610 on both loads, 336 points away from the reference. That difference already exists on first load and needs a separate calculation check.

The first myomer run kept BV on 115 of 144 designs while 130 lost cells. Checking totals alone missed 101 losses. On the repeat run the weight calculations agreed and no design requested loss confirmation. Token spelling changed on 140 of the 145 designs and on all 37 array designs. Raw path comparisons also flagged armor keys and era labels. The myomer and control tests compare armor values, types and decoded eras after loading. These tests establish preservation of the measured facts. They do not establish byte equality.

The final two runs used the same source tree after the review fixes. Each local run directory contains the receipt, rows, summary and `worktree-inputs.json`. The manifest records the base commit and raw byte hashes for 209 changed and untracked files, excluding Markdown, docs, OpenSpec and ignored files. Its SHA-256 was `97f6642e63a7ff1044f75f61063cd1c20d07ec0cb819696e58d7b4b874d84e11` before and after both runs. Both row hashes match the earlier runs on 113 changed files.

| Run directory             | SHA-256 of rows.ndjson                                             |
| ------------------------- | ------------------------------------------------------------------ |
| phase1-d5b4184e8-7829818c | `a6e5f85bdca4ccdb7694b36bb895345f81238fcf4b9117ec3f4640611d1ba5f1` |
| phase1-d5b4184e8-1de9ec0f | `f26a84d09b9fdd7368a465a17c10e61cca35bd3f105c0c906ce8b4685855b977` |

### Library and campaign tests

Two temporary tests used `git show` to read the original MTF files from mm-data at `50f7efef0c9f775b0258f8283525ed4f906e1985`, under `data/mekfiles/meks/3039u/`. Locust LCT-1L and Commando COM-2D passed through `importMTFDefinition`, the editor, the library writer and a fresh load. Their installations, myomer placements, armor, tonnage and engine rating matched the corresponding catalog inputs.

The library tests used real API handlers and in-memory SQLite. New BattleMechs kept the first fixed grid, distinct equipment copies and links across edits, removal and repeated saves. The Manticore, Shilone, Achileus, motorized field gun point and Centaur exercised the other editable families. The Manticore kept explicit zero jump movement and omitted unstated armor locations. Infantry retained missing tonnage. The capital ship save stopped before a write. The movement adapter can read infantry turn costs even when the full combat adapter refuses the family.

The browser version route returned three installations for version 1 and two for version 2 after a removal. Two roster entries of one design retained their separate assignments through launch and recovery. Co-op read the server roster and recovered both versions from a reopened durable store. The fast-forward runner completed a battle with a real saved custom design and a simulated canonical lookup. Substituting the latest save for the assigned revision changed left arm armor from 34 to 1 and allowed an unavailable revision to launch. Both tests failed as intended. Disabling read-only placement preservation failed 14 of the original 22 design tests.

Review added a deliberate edit for each of the five other editable families. Two passed initially. The Achileus and Centaur rewrote unrelated placements. The infantry save retained three removed guns and three bins, and the editor still counted 237 BV from the guns. All five edits now survive a cold reopen. A new infantry design also writes its installations. The vehicle combat projection omits an explicit zero because combat defaults to zero. A nonzero declaration survives library saves but blocks launch under the existing recording format.

Changing the Locust IIC 9 engine rating preserved its markers. A Baboon 6 engine change would occupy an existing marker cell. Bypassing the implicit engine slot check allowed the overwrite and failed that test. The old Locust draft test also reproduced a silent loss when the draft had neither a loss list nor myomer mounts. Refresh now lists all six missing cells and the save stops before a write.

An earlier run passed 2,256 tests across 107 named suites. Two optional infantry comparisons skipped because their external Java inputs were absent. Subsequent tests reproduced and corrected stale repair limits and a missing roster on direct encounter links.

### Assigned construction checks

These checks cover later uncommitted work on d5b4184e8. They overlap the earlier runs and should not be added to them. Migration 36 adds the assignment and construction tables. The server saves its own copy in the same transaction as the campaign. A failed checkpoint left the journal head and prior roster unchanged. Two instances retained versions 1 and 2 after version 52 pruned the earlier history and the source design was deleted. A separate test reopened the temporary SQLite file after deletion and received the same design and digest through the campaign route.

The first storage integration run failed 83 tests in nine suites. Legacy references without a usable source and deliberate attempts to save invalid pins accounted for the failures. The integrated rerun passed 1,028 tests in 74 named suites, with 11 skipped. Application and scripts typechecks passed at that point. A cold match-log test initially recovered 3 walking MP in place of the assigned 5. It now recovers 5 from the campaign copy and rejects changed or missing evidence. The test compared the stored and launched events. It used an IndexedDB test implementation and a simulated HTTP reader.

Force totals initially counted 100 tons and 1,897 BV for a pair that should have contributed 195 tons and 3,774 BV. The two campaigns used the same roster unit ID. Saving both identifiers on each assignment corrected the totals, including after a slot swap. Nine focused suites passed 174 tests. Deliberately dropping the campaign ID on swap, ignoring the recovery digest and treating a missing construction as a legacy record each failed a test. After restoring the changes, four focused suites passed 49 tests.

Browser launches, fast-forward and co-op now resolve each deploying roster instance separately. A verified copy for one instance cannot admit another with the same design reference. Repair checks recompute limits on load even if incorrect values carry a valid digest. The checks leave current damage intact and do not themselves advance the campaign head.

New matches retain the identity and digest of assigned built-ins in match metadata. Custom designs use the existing opening snapshot. The Atlas opening event compared byte for byte with the unbound control. The spectator path now writes the opening log before linking the match. Co-op recovery and rewind reject missing or mismatched evidence before moving stored history. Older recordings retain their existing recovery behavior. No historical event schema, recording, fixture or golden changed.

### Phase 1 independent review

Three read-only reviews covered library preservation, campaign capture and the consumers of saved construction. Tests reproduced both blocking findings. An independent follow-up checked the fixes and the damaged-record case and found no remaining blocker.

- **Older browser campaigns.** Adoption used to assign today's built-in design to a historical unit. A missing custom revision could also stop adoption after journal creation. Adoption now validates claims before genesis and keeps old units unbound. A later save captures only new assignments. Disabling the adoption exception failed three of ten tests.
- **Older battle armor and ProtoMech drafts.** Removing one installation could rewrite untouched source locations. The editor now distinguishes a known source row from a new installation. An unchanged draft still saves. An edit that leaves an installation of unknown origin stops before a library write and keeps the draft open. Bypassing that check failed two of 18 tests.
- **Damaged server records.** A corrupt envelope previously let unverified references through. Repair accepts matching independent copies and unlinked placeholders. An unbound reference still fails even if the player resubmits the original roster. The follow-up caught misleading recovery advice. The route test reproduced it and passed after the error directed the player to an intact server backup if available.

### Phase 1 verification and limits

The two disjoint Jest batches ran all 204 named suites on the working changes at d5b4184e8. They passed 1,548 and 2,154 tests respectively, including the historical v1 replay comparison. Eleven existing co-op retry and reload tests were skipped, as were two infantry comparisons requiring external Java inputs. After the final message correction the affected route suite passed all 32 tests, including the new damaged-record case. That rerun overlaps the 204 suites. The application and scripts passed typecheck. Formatting passed on 209 TypeScript files. Lint checked 123 files with ten file-length warnings and no errors.

Chromium ran all six scenarios in `e2e/campaign-customizer-handoff.spec.ts` in 40.5 seconds on isolated run `identity-2039688-1797087825`. The wizard refused a browser-only design, enrolled a server-saved version 2 and retained its reference across a failed save and a conflict retry. Mech Bay cold reload covered deletion of the source. The run used temporary storage and cleaned up its campaigns and library designs.

OpenSpec passed 248 of 248 items. The strict purpose check passed on 226 files and the CI contract check accounted for all 22 active changes. Strict terminology still failed with the same 16 errors and one warning in seven untouched files reported in Phase 0.

The following limits matter for conversion and release.

- The assigned-design route uses the campaign GET reader checks. It has no separate player or seat authentication and can return a copy after the library design was deleted. Force statistics accept a caller-supplied campaign ID.
- Browser recovery of a bound built-in requires the server and a matching current roster entry. Campaign deletion removes its copies. An old event stream alone cannot establish original built-in construction. Older unbound built-ins can still use today's catalog without historical proof. For custom units without a verified version, new launch and repair calculations are withheld.
- A library rename before assignment can change the displayed chassis and variant on an older custom revision. The capture reads those names from the library header. Mech Bay can still show a missing library source for a unit whose assigned copy is usable in battle.
- A failed lookup withholds repair limits. A later unrelated save can persist their absence. A subsequent successful load can recover bound limits. An older unbound unit may instead pick up current catalog values.
- The slot grid can show retained read-only cells as free. The save refuses conflicts. An old draft missing myomer placements needs a fresh load of the source to recover the evidence. Selecting the enhancement alone cannot supply those placements.
- Coverage is limited to the stated selections, operations and recordings. No production conversion, full historical replay comparison or rollout took place.

## Phase 2 interim comparison

These measurements used working changes on d5b4184e8. The source comparison ran while changes were in progress. It must be repeated on the integrated tree. The reference was MegaMek `48fcb2f64` and mm-data `50f7efef` from [the pin file](../../config/reference-policy/derivation.json). The uncompressed reference SHA-256 was `4e19c56b957de2a8fc70dbfd131e76b64caa05adf8ba145b1610cc6b3ec37d87`. No rulebook edition or errata was independently verified.

The first 15 suites passed 235 of 429 cases. The catalog BV reader matched all 9,815 totals before the corrections. Separately, two sequential cold captures through the BattleMech editor each opened, saved and reopened all 4,263 designs. Four first loads disagreed with Java. The editor dropped the per-location armor types. Another 33 changed on reopen. Four lost movement equipment, four lost the heat sink kit multiplier after a change of ID, and 25 had changed equipment contributions. These numbers describe the starting point. No final editor comparison is claimed.

The uncached source conversion and term comparison used blocking reference checks and the separate infantry weight export. All 9,815 source BV totals and 396,218 reported terms matched. The construction comparison returned exit code 1. The two validity disagreements were the Locust LCT-1L and Raven RVN-3X. The following weight counts are the report's classifications, which allow tolerances. They do not establish exact mass equality.

| Converted family | Designs | Validity matches | Weight matches | Weight differences | Incomplete or missing local weight |
| ---------------- | ------: | ---------------: | -------------: | -----------------: | ---------------------------------: |
| Aerospace        |     620 |              620 |              0 |                  0 |                                620 |
| Battle armor     |   1,188 |            1,188 |              0 |                  0 |                              1,188 |
| BattleMechs      |   4,263 |            4,261 |          3,168 |              1,095 |                                  0 |
| Capital          |     394 |              394 |              0 |                  0 |                                394 |
| Infantry         |   1,820 |            1,820 |              0 |                  0 |                              1,820 |
| ProtoMechs       |      86 |               86 |              0 |                  0 |                                 86 |
| Vehicles         |   1,444 |            1,444 |          1,217 |                 10 |                                217 |

No family has a complete comparison of construction quantities and settings. These reports measure converted sources. They cannot establish what an editor loads or saves. The local run directories under `sm-audit-reports` are `phase2-d5b4184e8-catalogbefore-fed0b7c2`, `phase2-d5b4184e8-baseline-2f837163` and `phase2-d5b4184e8-source-73fdedd5/terms`.

### Movement decision

The approved correction records the hexes entered along the complete-game AI's chosen route. Before the change, both C4 cases reproduced all six existing expectations for events, events without the creation stamp and final units. Two independent runs after the change produced identical event streams, unit states and digests. Only the expectations for those two generated games changed. The water-cooling correction was held out of both runs.

The event comparison corrects the initial report. **No dice rolls or damage events changed.** All 56 movement declarations gained the distance field. Recounting each path from its coordinates gave the recorded distance every time. The only other event changes were the target movement modifier and attack number on eight declarations and the matching numbers on eight resolutions. Only `hexesMovedThisTurn` changed in the final units. Seed 42 had two lower attack numbers on turn 7 and a player win by destruction on turn 8. Seed 12345 had six lower attack numbers on turns 18–20 and a draw on turn 20. All 201 tests in 12 named suites passed, including the five complete-game movement cases, historical v1 snapshot, legacy reader and replay checks. Old recordings without distance still use the recorded movement cost.

The first frozen search failure was one of **526** changed destinations. The default corpus produced 107 projections with 16,616 entries. Comparing by coordinate within each projection separated changed paths from shifts in sorted order. Of the 526, 402 cost less and remained reachable. Another 124 became reachable. A temporary independent search checked each route using successive path lengths, the same terrain step costs and the minimum number of hexside turns between directions. Each route stayed in bounds, avoided occupied intermediate hexes and matched the lowest total cost found.

The expanded check replaces the single exception for the clear-board run from (6, −4) to (5, −2). Facing southwest, entering (5, −3) first costs two steps plus one turn, within the three available MP. Entering (6, −3) first costs two steps plus two turns. See MegaMek `48fcb2f64`, MoveStep.java:580,3293,3575, TurnStep.java:77–79 and Compute.java:3099–3146.

The permanent test compares the frozen projection with an independent search by successive MP budgets. It retains the frozen path for ties. It compares the live projection against the entire ordered result, including path coordinates, costs, heat and refusal details. The frozen helpers and historical recordings remain unchanged. All four search tests passed with `P34_CORPUS_FULL=1` in 188.7 seconds. Across 2,272 projections and 330,966 entries, 11,981 cost less, including 3,182 newly reachable entries. The tests caught a deliberate change that discarded one-point improvements. Both checks share the terrain step calculator, so they provide independent evidence about route selection only.

### Heat and movement verification

The earlier report attributed a C4 failure to water cooling. The failing digests exactly matched the movement change captures. Neither C4 game had a nonzero water bonus. Both passed with the water correction in place and with the same movement expectations.

The two heat paths now share working sink capacity and the submerged bonus. In 11 named suites, 17 of 300 checks failed before the correction and the same 17 failed after extracting the shared capacity calculation. All 302 passed after correcting the bonus and adding prone and damaged-sink controls. The checks rejected deliberately ignoring posture or granting six extra cooling regardless of working capacity. At that stage, standing units in depth-one water still used a +2 estimate.

The integrated run passed 1,433 tests in 39 named suites and both TypeScript projects. This selection includes the default movement corpus, Phase 2 examples, C4 games and historical replay checks. Construction, the editor comparison and independent review were still open at this checkpoint.

### BattleMech editor recheck

Two fresh captures of 4,263 BattleMechs passed the repeatability check in `phase2-reopen-1797104263643` under the local `sm-audit-reports` directory. BV matched pinned Java for all 4,263 designs on first load and after cold save and reopen. No installed mount was added, lost or changed. No critical cell was lost. The writer still changed 49,088 cell spellings. There were no loss confirmations before saving. The first capture also retained movement points, both weight readings, validity and aggregate BV terms through the cycle.

The earlier capture in `phase2-reopen-1797103853388` had 241 mismatches. The editor's direct schema parser filled in an absent rear-facing field with false before the loader could read rear markers. Removing that default lets the loader recover omitted facing while respecting explicit front-facing edits. The save format stays unchanged. The BV reader recognizes unambiguous equivalent names, prices the Clan ER Flamer at 16, counts one-shot TSEMP at 98 once and excludes miscellaneous equipment from weapon counts. See MegaMek `48fcb2f64`, CLERFlamer.java:73, ISTSEMPOneShot.java:56 and MiscType.java:1784,6331–6335.

The Archer C library fingerprint changed because two center torso lasers at slots 10 and 11 now carry explicit rear facing. The regression test verifies both IDs, positions and facing, then reverses just those two flags on a comparison copy. That reproduces the committed hash exactly. The real SQLite save and reopen keep both rear-facing mounts and BV 1,811.

The full capture showed 52 tons used and 55 allocated on both Shadow Hawk LAM SHD-X1 and SHD-X2. The status bar omitted the bimodal type, charging six tons for conversion instead of nine (MegaMek `48fcb2f64`, TestMek.java:192-196). The status bar, mobile, overview and structure views now pass that type. The first LAM-only proof stopped because its synthetic five-ton change conflicts with fixed avionics. With an Atlas first for that control, `phase2-lam-1797105413409-atlas` repeated both captures of the 21 LAMs and the Atlas. All 22 agreed on weight before and after saving and matched pinned BV. Both Shadow Hawks read 55 tons. The full editor run preceded this targeted correction. The converted-source comparison above covers seven families and predates these changes.

### Combat decisions

Keep the existing BattleMech pilot wound penalty of +1 per wound and hull-down with cover at +2 total pending published verification. Without cover the hull-down modifier is zero. The pin omits the wound penalty and adds both cover modifiers (ComputeAttackerToHitMods.java:424–430, LosEffects.java:1142–1157 and ComputeTerrainMods.java:155,287–291). These two local decisions remain explicit differences.

Interactive and simulation attacks now share guidance and roll unlisted integer rack sizes in independent parts. Opaque legacy bin IDs cannot establish a munition variant. For standing units in depth-one water, leg placement determines the bonus where available and the local +2 estimate remains for missing placement. The physical attack preview now carries water depth and displays total self-damage. Charge and Death from Above use separate rules for submersion and normal-table locations (MegaMek `48fcb2f64`, TWRulesPhysical.java:257–266,288–292, ChargeAttackAction.java:362–381, DfaAttackAction.java:398–406 and TWGameManager.java:16942–16945).

### Integrated Phase 2 recheck

All 4,062 tests in 109 named suites passed, including the new controls, neighboring editor and combat tests, the two seeded C4 games and replay checks. Both TypeScript projects, generated schema checks and all 249 OpenSpec items passed. Six temporary changes caused eight expected failures across five suites. They removed the bimodal type, gave standard ammo the Artemis bonus, reused a cluster result, counted a damaged double sink, treated a depth-one torso as wet or moved prone DFA hits to the front. All six files were restored before the integrated run.

This is targeted verification. The seven-family construction differences, missing runtime comparisons and independent review remain open. Published rules and errata have not been independently checked.

### Phase 2 verification checkpoint

The fresh conversion used 9,815 source files from mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985` and the pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` reference. The reference SHA-256 was `bb1c1bf38eedf821ddd665a441c9c949a1ae255ceecfebc81d6fa2ed5cff0f77`. The first validity comparison found one error. The Revenant's zero-slot control was required to occupy a location. The completed rerun (`terms3`) compared the following populations after the placement correction.

| Family       | BV and validity both matched | Comparable mass matched | Unchanged library save     |
| ------------ | ---------------------------: | ----------------------: | -------------------------- |
| BattleMechs  |                        4,263 |                   4,263 | 4,263 reopened             |
| Vehicles     |                        1,444 |                   1,444 | 1,444 reopened             |
| Aerospace    |                          620 |             unavailable | 620 reopened               |
| Capital      |                          394 |             unavailable | 394 refused before writing |
| Battle armor |                        1,188 |             unavailable | 1,188 reopened             |
| Infantry     |                        1,820 |             unavailable | 1,820 reopened             |
| ProtoMechs   |                           86 |                      86 | 86 reopened                |

Every compared BV term matched. The aggregate weight and quantity reports still return false. Four families lack comparable local component masses. Only ProtoMechs have a complete local quantity comparison. A matched validity flag does not establish that every constraint or verifier setting is implemented.

Two sequential BattleMech captures on `b66ecfd35` produced identical rows (SHA-256 `ce513a0d7b4a990ec4bcb4dc4124b4736a75c7ff52afbbe4b3a4538402b78660`). There were no lost critical cells or lost, changed or added mounts. The writer changed 49,158 cell spellings. The [separate six-family check](../../scripts/runtime-roundtrip/README.md#other-families) compared BV and editor fingerprints on the five supported families and verified the capital refusal. These measurements precede the final review fixes.

Opus verified the corrected charge return arc and directional quad kicks. For biped side kicks, `Mek.java:2990-3012` selects the near leg. Two captures agreed that the turn 20 right-side kick in generated C4 seed 12345 changed events 415 and 416 and the resulting left/right leg damage. The rolls, turn-limit draw and seed 42 stayed unchanged. The approved update changes the three seed 12345 hashes only. Existing recordings and their checks remain intact.

After review, a scoped export passed 4,405 tests in 126 named suites, both TypeScript projects, generated schema checks and 248 OpenSpec validations. A Chromium comparison showed the Revenant at 28.5 t before and 30.0 t after, both BV 826. The same 65-ton charge forecast changed from 28 damage on the punch table to 26 on the normal table, with 7 self-damage. The Mackie MSK-6S displayed 214 points from 20 tons of primitive armor.

### Phase 2 publication checks

The clean checkout at `3a41102bc` excludes the separate campaign work. Both the committed catalog reader and the converted-source comparison matched all 9,815 reference BVs. All 9,815 validity flags matched. The [catalog reader](../../scripts/runtime-path-bv/catalog-comparison.mjs) joined by catalog file and verified source identity. Its row SHA-256 was `135ca3a7d83281cb041d45d58d82a374e7740b5d9dc8e66c09abab59b3244f3d`.

The construction command returned exit code 1. The aggregate reports flag unavailable measurements and four verifier settings. The three families with additive mass produced 50,054 comparisons, including totals and grouped mounted-equipment sums. All matched within numerical precision. Of these, 86 had a nonzero floating-point difference, at most 3.56 × 10⁻¹⁵ tons. None needed the wider 1% threshold. Grouped sums alone cannot prove that each installation survived a save.

The quantity comparison matched 24,069 individual values. Missing values include separate rounded mass for BattleMechs and 1,217 vehicles, vehicle slot counts and both mass calculations and slot counts for aerospace and capital units. Battle armor and infantry have no local adapter for these five quantities. Aerospace exposes a mass bound, battle armor needs trooper-level equipment mass, and infantry transport weight cannot substitute for additive component mass.

Four existing settings differ on the maximum permitted overweight. The common handler allows zero excess. MegaMek allows 0.25 tons for 548 fighters, 39 aerospace small craft, 185 advanced aerospace units and 209 capital small craft (`48fcb2f64`, `TestAero.java:793`, `TestSmallCraft.java:560`, `TestAdvancedAerospace.java:661`). None of these 981 designs falls in the disputed interval. The verifier also reports 68 unavailable settings and no local equivalent for the per-unit ammunition tech level. See the [settings comparison](../../scripts/unit-bv-parity.md#accepted-d3-settings-exclusions-2026-11-09).

The converter reproduced the Javelin JVN-10U rules level and index entry from `Javelin JVN-10U.mtf:27` and the Revenant UBM-1A equipment entry from `Revenant UBM-1A.mtf:40` at the mm-data pin above. The distinct, pre-existing Revenant rules level difference remains. The catalog says experimental while the converter reads advanced from line 29. Only its missing robotic control was approved for correction.

The six-family editor check produced identical results on all 5,552 rows before and after review. The shared heat sink mapper now preserves the editor's double heat sink display names. Repeating the source comparison at `c73670038` produced byte-identical BV, validity, weight and quantity rows.

At `03d7431d3`, two fresh runs split the 4,263 BattleMechs into three groups each, first by contiguous ranges and then by taking every third design. Both produced row SHA-256 `ce513a0d7b4a990ec4bcb4dc4124b4736a75c7ff52afbbe4b3a4538402b78660`, identical to the earlier single-group run. Every design retained its BV and validity. Both weight calculations agreed on every design.

The original positive control changed tonnage and triggered the layout guard on designs such as the Matador. The control now changes the year on a separate copy and requires both the saved data and the editor view to detect the change. Comparing either side with itself failed the control in all four trials. The clean checkout passed 4,449 tests in 128 named suites, 32 verification-tool tests and both TypeScript projects.

Chromium showed the same unedited Revenant on both builds. For the charge, a temporary page mounted the production forecast with the same 65-ton attacker, five hexes moved and 70-ton target. This isolates the displayed damage and table from the attack picker.

| Example  | Before                                                                     | After                                                                             |
| -------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Revenant | [28.5 tons](2026-12-12-shared-calculations/revenant-before.png)            | [30 tons with robotic control](2026-12-12-shared-calculations/revenant-after.png) |
| Charge   | [28 damage, punch table](2026-12-12-shared-calculations/charge-before.png) | [26 damage, normal table](2026-12-12-shared-calculations/charge-after.png)        |

Refit records still cannot price retained equipment absent from their construction data. Aerospace engine allowances, tripod side-kick dice and the published rulebook checks remain unresolved.

### Compatibility checks after hosted testing

The original 156-suite trial missed two Atlas regressions. Seven omitted facing flags changed the recorded construction hash. Applying the existing false default in the combat schema restored the original hash. In an older portable save, two assigned lasers carried both a false flag and a rear slot marker. Removing those markers raised BV from 1,897 to 1,932. The editor now keeps both markers through an unchanged save and reopen. The original import and recording checks pass unchanged.

Fresh exports changed six documentation examples. The Atlas now explicitly records the two rear lasers. The vehicle keeps its stated zero jump movement and omits two unstated armor locations. Four families omit unspecified facing flags. Battle armor and ProtoMechs retain equipment source row numbers. The infantry example is byte-identical.

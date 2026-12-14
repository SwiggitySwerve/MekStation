# Campaign house rules

**Approved direction · 12 December 2026.** Start with a versioned default. Let the game master (GM) change supported rules, reset them and reuse a preset. Show players the differences before deployment. Lock the effective rules into each battle so changes affect future battles only. Every mode uses the same calculations.

**Older campaigns.** For future battles, automatically pin an older campaign to v1 only when its prior behavior is demonstrably equivalent. If any rule differs or the evidence is incomplete, ask the GM to review the differences and choose before the next launch. Existing battles retain their original behavior in either case.

**Status · 14 December 2026 UTC.** Phase 2 fixed the v1 defaults. The [engine and solo authority](#phase-3--engine-and-authority) and the [local owner controls](#phase-4--gm-and-player-experience) now also support [shared review and recorded battles](#phase-5--compatibility-and-cutover). The cutover checks use stopped copies. No player store was switched.

## What a group can do

A GM starts a campaign with **MekStation v1**. The group wants pilot wounds to have no effect on ranged attacks. The GM changes that one setting. Players see “1 house rule · Ranged penalty per pilot wound, +1 → 0” before deployment. After the first battle starts, the GM restores the default. Resuming that battle tomorrow still uses 0. The next battle uses +1. Both replay screens explain the result from their own records.

Keep battle rules separate from the [Casual, Standard, Full and Custom campaign presets](../../src/types/campaign/CampaignPreset.ts). Choosing a battle preset must leave starting funds, personnel, repairs, campaign progression and scenario objectives untouched. A saved preset is a template. Applying it copies its contents into the campaign. Renaming, editing or deleting the template cannot change a campaign that already used it.

## First two settings

**MekStation v1 defaults were frozen on 14 December 2026 UTC.** The [Phase 2 checks](../../docs/audits/2026-12-12-mekstation-direction.md#cross-engine-attack-checks) verify both defaults for BattleMech ranged attacks. These are local choices. Published editions and errata have not been independently verified.

| Recorded key | MekStation v1 | Allowed alternative | Scope |
| --- | --- | --- | --- |
| `rangedPenaltyPerWound` | +1 per effective wound | 0 | Use the attacking BattleMech pilot's effective wounds. Preserve base gunnery, piloting rolls, consciousness and physical attacks. |
| `hullDownCover` | `replace` gives +2 total in place of the ordinary +1 | `stack` gives +2 and the ordinary +1 | Use the target BattleMech's posture and actual partial cover. Hull-down without cover gives 0 in both modes. Cover alone stays +1. |

For gunnery 4 at short range, two wounds, a hull-down target in partial cover and no other modifiers, the required rolls are **8** with defaults, **6** with only the wound penalty off, **9** with only stacking on and **7** with both changes. Test each modifier row as well as the total. A roll of 7 distinguishes the default miss from the combined hit.

The [pinned reference](../../config/reference-policy/derivation.json) at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` omits the BattleMech wound penalty (`ComputeAttackerToHitMods.java:424–430`) and adds the two cover terms (`LosEffects.java:1142–1157`, `ComputeTerrainMods.java:155,287–291`). A correction to these defaults requires a new version.

## Phase 3 — engine and authority

### One definition per rule

1. Create one typed definition per supported key with its stable ID, scope, allowed values, default by version, player label, explanation and owning calculation. Derive validation, the default comparison and UI controls from it. Reuse the [campaign metadata conventions](../../src/types/campaign/options/campaignOptionMeta.ts). Keep calculations in their domain owners. Accept only listed choices and bounded numbers. Exclude scripts, expressions and arbitrary formulas.
2. Use the frozen MekStation v1 defaults. Store the campaign's exact default ID and version plus sparse overrides. An omitted override means inherit. An explicit zero is a value. Reset removes the key. Remove redundant overrides equal to the pinned default. A later correction requires a new version. Existing campaigns stay pinned. When another version exists, offer an explicit upgrade with a before-and-after review, including inherited changes and any incompatible choices.
3. Give the resolver a strict, pure input and return either all effective settings or field-specific errors. Reject unknown new keys, unsupported versions, invalid combinations, strings posing as numbers and out-of-range values on edit, import and launch. Preserve a failed draft for correction. Never silently substitute today's default.
4. Continue to carry existing `optionalRules` flags separately. Keep the four controls in [ScenarioRulesEditor](../../src/components/gameplay/pages/ScenarioRulesEditor.tsx) working. Neither a flag nor an encounter patch may override the same typed choice a second time. Before promoting any flag, inventory aliases and consumers, consolidate parsing and prove equivalent behavior. Preserve historical tokens, including non-rule data such as `terrain:*`. Keep forced withdrawal, visibility and victory conditions in their existing fields.

### Example records

The [campaign selection](../../src/types/gameplay/HouseRules.ts) lives in `body.houseRules`. The owner saves a single override. The battle records both values so it can stand on its own. Revision 12 identifies the saved selection. A later reset creates a new revision with empty overrides.

```json
{
  "houseRules": {
    "baseId": "mekstation",
    "baseVersion": 1,
    "revision": 12,
    "overrides": { "rangedPenaltyPerWound": 0 }
  }
}
```

The corresponding excerpt from the opening event's configuration is self-contained.

```json
{
  "houseRules": {
    "baseId": "mekstation",
    "baseVersion": 1,
    "sourceRevision": 12,
    "values": { "rangedPenaltyPerWound": 0, "hullDownCover": "replace" }
  }
}
```

The selection's revision identifies the last rules change. Keep it for provenance. The current journal head or snapshot version protects a write. An unrelated campaign save can advance either counter without changing the rules players reviewed.

### Saving rules in a solo campaign

- **Establish ownership first.** The [campaign authority spec](../specs/campaign-authority/spec.md) leaves solo identity open under `FN-ob2-identity-before-hosted-deployment`. The [command route](../../src/pages/api/campaigns/%5Bid%5D/commands.ts) requires a co-op seat. Define a trusted solo owner identity bound to this campaign at creation or verified adoption. Authenticate that owner at commit, including for solo journal campaigns. Keep the seat check intact. A closed host or an empty seat list cannot prove local ownership. Refuse edits if ownership or [storage authority](../../src/lib/campaign/authority/campaignAuthorityMode.ts) is unresolved.
- **One operation.** Only `SetHouseRules` may change a selection. Use it for the initial choice, edits, resets, preset application and migration. Validate the complete selection, expected campaign version or journal head and stable command ID. On a stale edit show the saved and proposed differences. An authorized exact retry returns its receipt. Refuse a reused ID with a different payload. A refusal changes no state and broadcasts nothing.
- **Snapshot storage.** Commit the validated selection and receipt under a version check. On every ordinary [whole-campaign PUT](../../src/pages/api/campaigns/%5Bid%5D.ts), preserve the stored selection server-side in the same write, even if the submitted copy differs or is absent. An initial PUT cannot supply its own rules. This route currently checks host identity only when a live host exists.
- **Journal storage.** Submit the verified owner's operation directly to the [campaign pipeline](../../src/lib/campaign/authority/campaignCommandPipeline.ts). Add the selection to [authoritative state](../../src/types/campaign/CampaignSync.ts), event replay and [conflict classification](../../src/lib/campaign/authority/campaignCommandFieldSet.ts). Rebuild it from the journal after restart. An envelope cache cannot replace it.
- **Phase 3 scope.** Both storage modes were exercised against the AI before the shared launch paths were enabled. A launch must never drop a saved override.

### From preview to a recorded battle

1. **Preview.** Resolve the selection against its pinned defaults. Display it alongside the scenario flags. Bind rules readiness to a canonical digest of the effective settings in stable key order. Exclude save counters, template names and timestamps. A changed rule requires a fresh review. An unrelated save alone leaves rules readiness intact. Keep independent roster, scenario and campaign checks in force.
2. **New launch.** Resolve again from trusted data inside the final write guard. Compare with the reviewed digest. If an edit changed the rules first, refuse the stale launch and refresh the summary. If launch wins, the edit affects the next battle. No campaign-specific per-encounter overrides in the first release.
3. **Record.** Require a strict, versioned `houseRules` block in [IGameConfig](../../src/types/gameplay/GameSessionUnitTypes.ts) for every new-format battle, including default games. Store the pinned default identity, applicable rules revision and **all effective values**, including inherited values. Carry it in the opening [GameCreated event](../../src/utils/gameplay/gameEvents/lifecycle.ts) with the seed and other launch facts. Keep the default definitions needed to explain each recorded version. A digest alone cannot recover values.
4. **Retry.** Save the accepted request fingerprint and resolved rules with the match. Recheck current access and look up the original launch before resolving any new rules. If it exists, compare the submitted inputs against the accepted request. Refuse changed inputs. An exact retry reuses the original match and its rules even after a campaign edit. Use that record for [encounter linkage and completion](../../src/services/encounter/EncounterLifecycle.ts).
5. **Play and resume.** Read the match copy for projections, decisions, resolution, recovery and replay. Reject post-launch rule patches. A rewind within a battle retains its opening rules. Starting over with different rules requires a new battle. A GM correction to a particular result remains a separate intervention.

### New and historical battle records

The [opening schema](../../src/lib/events/replay/CombatLifecycleBaselineSchemaPack.ts) requires the complete selection for [producer 3](../../src/types/gameplay/ReplayFidelityVersion.RULES.md). Phase 3 exercised these semantics in development while public readers and writers stayed at 2. Phase 5 enabled the new writer after verifying the readers.

| Record | Calculation and display |
| --- | --- |
| Historical producer without a block | Preserve the original event and flags. Replay recorded outcomes. For resumed calculations use the frozen behavior verified for that producer. Show “Rules not recorded”. Never write a synthetic version into history. |
| Supported producer requiring a block | Use its validated, complete values. A missing or malformed block is an error, including on default games. |
| Unsupported version or unresolved historical behavior | Preserve the original. Allow review of recorded facts where supported. Refuse continuation that would require guessing and explain the recovery or upgrade needed. |

The table describes the [opening reader](../../src/utils/gameplay/battleOpening.ts). Both `d5b4184e8` and later builds stamped 2. At that revision the interactive calculation gave +2 for uncovered hull-down, +1 per wound and no leg-hit redirection or absorption. MekStation v1 gives 0 without cover. The [historical comparison](../../docs/audits/2026-12-14-phase-3-campaign-encounters.md#historical-continuation) supports that specific BattleMech case with verified external provenance. The version alone cannot distinguish those builds. The rehearsal refuses to certify an active battle whose behavior is uncertain.

### Solo integration map

The [solo service](../../src/lib/campaign/battle/soloEncounter.ts) uses the [owner binding](../../src/lib/campaign/authority/soloAuthority.RULES.md), [scenario binding](../../src/lib/campaign/battle/soloScenario.ts) and [campaign action path](../../src/lib/campaign/battle/RULES.md). The table retains the original integration map for connecting the remaining callers. The [solo operations page](../../src/pages/gameplay/campaigns/%5Bid%5D/operations.tsx) now uses this launch path. The [shared review](#phase-5--compatibility-and-cutover) uses the same versioned settings.

| Boundary | Implementation work and first regression check |
| --- | --- |
| Campaign mission | [Scenario bridge](../../src/lib/campaign/encounter/buildEncounterFromScenario.ts), [REST materialization](../../src/lib/campaign/encounter/materializeCampaignMissionEncounter.rest.ts) and [mission page](../../src/pages-modules/gameplay/campaigns/missionLaunchPage.helpers.ts) start with empty flag lists. Follow a nondefault campaign through [launch and retry](../../src/lib/campaign/encounter/launchCampaignEncounter.ts) and [encounter conversion](../../src/services/encounter/encounterToGameSession.ts). Check the actual playable session. [EncounterService](../../src/services/encounter/EncounterService.ts) currently links an ephemeral session ID. |
| Ranged attacks | Route the resolved settings through [to-hit](../../src/utils/gameplay/toHit/calculate.ts), [C3](../../src/utils/gameplay/toHit/c3.ts), [forecast](../../src/utils/gameplay/toHit/forecast.ts), [map projection](../../src/utils/gameplay/combatProjection.toHit.ts), [interactive](../../src/utils/gameplay/gameSessionCore.attackToHit.ts) and [simulation](../../src/simulation/runner/phases/weaponAttackToHit.ts). [Hydration](../../src/utils/gameplay/toHit/stateHydration.ts) needs attacker family as well as target family. Test mixed pairs in both directions. Keep other families' results unchanged. |
| AI | [Fire coordination](../../src/simulation/ai/AIFireCoordinator.ts) and [target scoring](../../src/simulation/ai/AttackAITargetScoring.ts) estimate hits from gunnery and range. Supply the same rule-aware attack projection where a candidate shot is known. Keep coarse estimates identifiable and separate from legal attack numbers. Check the AI's declared and resolved shot against the player's. |
| Recovery | [Session hydration](../../src/utils/gameplay/gameSessionCore.ts) reads the opening config. Check every [InteractiveSession adoption path](../../src/engine/InteractiveSession.ts) and scratch decision. [Simulation snapshot loading](../../src/simulation/snapshot/SnapshotManager.ts) currently resets flags. Compare full configuration and the next command after resume with uninterrupted play. |

## Phase 4 — GM and player experience

The [campaign wizard](../../src/components/gameplay/pages/campaigns/create/CreateCampaignPage.soloSections.tsx) and [operations page editor](../../src/components/gameplay/soloDesk/SoloRulesPanel.tsx) implement these choices for the local owner. [Chromium checks](../../docs/audits/2026-12-14-phase-4-solo-campaign.md#browser-coverage) reset the rules while a battle is active. That battle and its replay retain the launch values. The second deployment uses the reset defaults. A stale review in another tab cannot launch.

- Offer a separate **Battle rules** choice during [campaign creation](../../src/components/gameplay/pages/campaigns/create/CreateCampaignPage.sections.tsx) and an editable section in the existing campaign area after creation. Default campaigns need no extra setup. Let the GM review changes, save or cancel, reset one choice, and confirm a reset of all choices. State which battles are affected.
- Support **Save as preset** and **Apply preset**. Start with a local collection of named templates containing a format version, pinned default identity and validated overrides. Applying a template replaces the draft selection after a diff review. Only saving the campaign publishes the change. If sharing is added, validate imported data before preview. The existing [campaign import helper](../../src/lib/campaign/presetService.ts) only checks the outer object.
- Reuse one read-only **Battle rules** summary in [mission readiness](../../src/pages-modules/gameplay/campaigns/missionLaunchReadinessPanel.tsx), pre-battle, battle details and [replay](../../src/components/audit/replay/GameReplayPage.header.tsx). Show the version and changed count, each default and effective value, and a way to expand all rules. For zero changes say “Using defaults”. Distinguish a future campaign edit from the rules frozen for the current battle.
- Give players the summary without editing controls. Use labelled native controls, keyboard selection, text for changed values, a disclosure with expanded state, announced errors and focus return after reset. Keep unpublished drafts out of other players' views.

## Phase 5 — compatibility and cutover

### 5.1 Shared authority, hosted play and conversion rehearsal

- **GM access.** The [campaign source](../../src/lib/campaign/authority/sharedCampaignRules.ts) checks the actor, current GM seat, live host and durable campaign state when it commits `SetHouseRules`. Imports, guest approvals, direct writes and tactical seats cannot authorize an edit.
- **Player review.** Players see the saved version and effective differences in the lobby. A [review](../../src/services/campaignPersistence/CampaignRuleReviews.ts) belongs to the active participant and the current selection. An unrelated save preserves it. A change to the settings requires everyone to review again, even when the GM restores earlier values. Drafts and preset names stay private.
- **Launch and retry.** The [co-op launch](../../src/lib/multiplayer/server/coopMissionCreate.ts) binds the selection, scenario flags, units and mission to the accepted request. The source checks again after preparation. An authenticated retry can recover that match after a lost reply. An incompatible retry cannot replace it. An ordinary [encounter](../../src/lib/campaign/authority/encounterRules.ts) resolves the campaign from the saved forces and refuses conflicting assignments.
- **In play.** [Hosted matches](../../src/lib/multiplayer/server/ServerMatchHostBootstrap.ts) record the server match ID and use the host's dice, including opponent rolls. [Local recordings](../../src/engine/RULES.md) retain separate dice and AI draws. Reconnect, restart and rewind use the recorded inputs. A partial viewer log does not authorize continuation.
- **Older campaigns.** The [offline rehearsal](../../src/services/persistence/cutover/rehearsal/README.md) preserves active choices. A verified match across the supported historical comparisons allows a single v1 pin. A difference or unknown behavior leaves a persistent GM decision. The GM can cancel and return later. New launches stay on hold until the decision is saved. A browser-only campaign needs an authorized adoption before it can participate in the switch.

### 5.2 Activation

The reader and writer both support [producer 3](../../src/types/gameplay/ReplayFidelityVersion.RULES.md). Campaign revision, preset version, storage schema and replay version remain distinct. A campaign edit changes future battles only. Older openings retain their original bytes and identity.

The [verification record](../../docs/audits/2026-12-14-phase-5-shared-battles.md) covers the integrated application and isolated copies. A real switch requires an inventory of every source and profile, a write stop, a verified backup, an independently restored copy and a reconciled stage. A clean copy can still be waiting for a GM. Require `activationReady` for every supplied set and separately account for omitted stores. Keep the originals available for rollback.

## Verification before release

| Test | Evidence to require |
| --- | --- |
| Presets and validation | Extend [campaign creation](../../src/components/gameplay/pages/campaigns/create/__tests__/CreateCampaignPage.preset.test.tsx) and [preset tests](../../src/lib/campaign/__tests__/presetService.test.ts). Exercise reset, apply, cancel, opt-in upgrades, zero, fractional and unknown values. Verify an invalid import leaves the saved campaign unchanged. |
| Default and custom calculations | Extend [wounds](../../src/utils/gameplay/toHit/__tests__/Phase2CombatToHit.test.ts), [cover](../../src/utils/gameplay/toHit/__tests__/Phase2ModifiersHullDown.test.ts) and [preview agreement](../../src/engine/__tests__/InteractiveSession.attackProjectionAgreement.scenario.test.ts). Exercise all four combinations, no wounds, no cover, C3 and mixed families. Run two campaigns concurrently to catch shared mutable defaults. |
| Permission and storage | Extend [record authorization](../../src/__tests__/api/campaigns/campaignCoopRecordAuthz.test.ts), [command conflicts](../../src/lib/campaign/authority/__tests__/campaignCommandConflict.test.ts) and [public projection](../../src/lib/campaign/sync/__tests__/campaignPublicAppliedView.integration.test.ts). Save and restart a solo campaign under both storage modes without a co-op seat. Try a player, a revoked GM, another campaign's GM, a stale tab, an omitted field and a direct overwrite while the host is offline. Verify no partial writes or private data leaks. |
| Readiness and conversion | Confirm an unrelated save preserves rules readiness, a change invalidates it and a stale launch fails. Test matching, different and unknown prior behavior. Only the matching campaign auto-pins. Cancel and retry GM review. Check a historical battle without a block, a new default battle and a new record missing its required block. |
| Launch and recovery | Extend [campaign launch](../../src/lib/campaign/encounter/__tests__/launchCampaignEncounter.test.ts), [host bootstrap](../../src/lib/multiplayer/server/__tests__/MatchHostRegistry.unitBootstrap.test.ts), [co-op creation](../../src/lib/multiplayer/server/__tests__/coopMissionCreate.test.ts), [seeded recovery](../../src/engine/__tests__/interactiveSessionRecoveryDeterminism.test.ts) and [rewind](../../src/lib/multiplayer/server/__tests__/ServerMatchHost.rewindRebuild.test.ts). Race a save against launch, retry, disconnect, restart and compare the next rolls, events, state and outcome. |
| Player journey and history | Extend [encounter continuity](../../e2e/encounter-combat-continuity.spec.ts), [replay writer coverage](../../src/lib/events/replay/__tests__/ReplayLaunchPaths.writer.contract.test.ts) and [reader compatibility](../../src/lib/multiplayer/server/__tests__/replayFidelityReaderCompatibility.test.ts). Play the two-battle example with a GM and two players. Reopen both after deleting the template and changing defaults. Verify old recordings and their checks unchanged. |

The [Phase 3 change](../changes/run-authoritative-campaign-encounters/tasks.md) covers the development service and its nine capability specifications. The [Phase 4 change](../changes/play-a-solo-campaign-battle/tasks.md) covers the playable solo loop and local presets. The [Phase 5 change](../changes/activate-shared-campaign-battles/tasks.md) covers shared authority, recording and the rehearsal. For later changes, reconcile overlapping work first. Record a failing example before each correction, verify refactors separately and show that dropping one setting breaks the end-to-end check. Retain old recordings and attribute any changed digest before a decision.

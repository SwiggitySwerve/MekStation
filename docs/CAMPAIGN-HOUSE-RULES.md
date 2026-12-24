# Campaign house rules

**Approved direction · 12 December 2026.** Start with a versioned default. Let the game master (GM) change supported rules, reset them and reuse a preset. Show players the differences before deployment. Lock the effective rules into each battle so changes affect future battles only. Every mode uses the same calculations.

**Older campaigns.** For future battles, automatically pin an older campaign to v1 only when its prior behavior is demonstrably equivalent. If any rule differs or the evidence is incomplete, ask the GM to review the differences and choose before the next launch. Existing battles retain their original behavior in either case.

**Status · 14 December 2026 UTC.** Phase 2 fixed the v1 defaults. The [engine and solo authority](#phase-3--engine-and-authority) and the [local owner controls](#phase-4--gm-and-player-experience) now also support [shared review and recorded battles](#phase-5--compatibility-and-cutover). The cutover checks use stopped copies. No player store was switched.

## What a group can do

A GM starts a campaign with **MekStation v1**. The group wants pilot wounds to have no effect on ranged attacks. The GM changes that one setting. Players see “1 house rule · Ranged penalty per pilot wound, +1 → 0” before deployment. After the first battle starts, the GM restores the default. Resuming that battle tomorrow still uses 0. The next battle uses +1. Both replay screens explain the result from their own records.

Keep battle rules separate from the [Casual, Standard, Full and Custom campaign presets](../packages/engine/src/types/campaign/CampaignPreset.ts). Choosing a battle preset must leave starting funds, personnel, repairs, campaign progression and scenario objectives untouched. A saved preset is a template. Applying it copies its contents into the campaign. Renaming, editing or deleting the template cannot change a campaign that already used it.

## First two settings

**MekStation v1 defaults were frozen on 14 December 2026 UTC.** The Phase 2 checks (`git show 718d1917c:docs/audits/2026-12-12-mekstation-direction.md`) verify both defaults for BattleMech ranged attacks. These are local choices. Published editions and errata have not been independently verified.

| Recorded key            | MekStation v1                                        | Allowed alternative                  | Scope                                                                                                                              |
| ----------------------- | ---------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `rangedPenaltyPerWound` | +1 per effective wound                               | 0                                    | Use the attacking BattleMech pilot's effective wounds. Preserve base gunnery, piloting rolls, consciousness and physical attacks.  |
| `hullDownCover`         | `replace` gives +2 total in place of the ordinary +1 | `stack` gives +2 and the ordinary +1 | Use the target BattleMech's posture and actual partial cover. Hull-down without cover gives 0 in both modes. Cover alone stays +1. |

For gunnery 4 at short range, two wounds, a hull-down target in partial cover and no other modifiers, the required rolls are **8** with defaults, **6** with only the wound penalty off, **9** with only stacking on and **7** with both changes. Test each modifier row as well as the total. A roll of 7 distinguishes the default miss from the combined hit.

The [pinned reference](../config/reference-policy/derivation.json) at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` omits the BattleMech wound penalty (`ComputeAttackerToHitMods.java:424–430`) and adds the two cover terms (`LosEffects.java:1142–1157`, `ComputeTerrainMods.java:155,287–291`). A correction to these defaults requires a new version.

## Phase 3 — engine and authority

### One definition per rule

1. Create one typed definition per supported key with its stable ID, scope, allowed values, default by version, player label, explanation and owning calculation. Derive validation, the default comparison and UI controls from it. Reuse the [campaign metadata conventions](../packages/engine/src/types/campaign/options/campaignOptionMeta.ts). Keep calculations in their domain owners. Accept only listed choices and bounded numbers. Exclude scripts, expressions and arbitrary formulas.
2. Use the frozen MekStation v1 defaults. Store the campaign's exact default ID and version plus sparse overrides. An omitted override means inherit. An explicit zero is a value. Reset removes the key. Remove redundant overrides equal to the pinned default. A later correction requires a new version. Existing campaigns stay pinned. When another version exists, offer an explicit upgrade with a before-and-after review, including inherited changes and any incompatible choices.
3. Give the resolver a strict, pure input and return either all effective settings or field-specific errors. Reject unknown new keys, unsupported versions, invalid combinations, strings posing as numbers and out-of-range values on edit, import and launch. Preserve a failed draft for correction. Never silently substitute today's default.
4. Continue to carry existing `optionalRules` flags separately. Keep the four controls in [ScenarioRulesEditor](../src/pages-modules/gameplay/encounters/ScenarioRulesEditor.tsx) working. Neither a flag nor an encounter patch may override the same typed choice a second time. Before promoting any flag, inventory aliases and consumers, consolidate parsing and prove equivalent behavior. Preserve historical tokens, including non-rule data such as `terrain:*`. Keep forced withdrawal, visibility and victory conditions in their existing fields.

### Saving a choice

[`SetHouseRules`](../packages/server/src/lib/campaign/authority/campaignRulesCommand.ts) is the only way to change a campaign's selection (`houseRules` in the campaign record): first choice, edits, resets, preset application and migration. [Solo authority](../packages/server/src/lib/campaign/authority/soloAuthority.RULES.md) gives the ownership, version and receipt rules. A refusal changes no state and broadcasts nothing. A stale edit shows the saved and proposed differences. An ordinary whole-campaign save keeps the stored selection, whatever the submitted copy says. The selection's revision names the last rules change; it does not guard a write.

### From preview to a recorded battle

1. **Preview.** Resolve the selection against its pinned defaults and show it beside the scenario flags. Bind rules readiness to a digest of the effective settings in stable key order, without save counters, template names or timestamps. A changed rule requires a fresh review; an unrelated save does not.
2. **New launch.** Resolve again from trusted data inside the final write guard and compare with the reviewed digest. If an edit came first, refuse the stale launch and refresh the summary. If the launch wins, the edit affects the next battle. There are no per-encounter overrides of campaign rules, and a launch never drops a saved override.
3. **Record.** Every new battle, default games included, carries a strict, versioned `houseRules` block in [IGameConfig](../packages/engine/src/types/gameplay/GameSessionUnitTypes.ts) and its opening `GameCreated` event: the pinned default identity, the selection revision and **all effective values**. Keep the default definitions needed to explain each recorded version; a digest cannot recover values.
4. **Retry.** Save the accepted request fingerprint and resolved rules with the match. Recheck access and look up the original launch before resolving new rules. An exact retry reuses the original match and its rules, even after a campaign edit; changed inputs are refused.
5. **Play and resume.** Projections, decisions, resolution, recovery and replay read the match's copy. Reject rule patches after launch. A rewind keeps the opening rules; different rules need a new battle. A GM correction to one result is a separate intervention.

An estimate that does not use the battle's rules, such as the computer player's coarse score, stays separate from legal attack numbers.

### New and historical battle records

| Record                                                | Calculation and display                                                                                                                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Historical producer without a block                   | Preserve the original event and flags. Replay recorded outcomes. For resumed calculations use the frozen behavior verified for that producer. Show “Rules not recorded”. Never write a synthetic version into history. |
| Supported producer requiring a block                  | Use its validated, complete values. A missing or malformed block is an error, including on default games.                                                                                                              |
| Unsupported version or unresolved historical behavior | Preserve the original. Allow review of recorded facts where supported. Refuse continuation that would require guessing and explain the recovery or upgrade needed.                                                     |

The [opening reader](../packages/engine/src/utils/gameplay/battleOpening.ts) does this. [Replay producer versions](../packages/engine/src/types/gameplay/ReplayFidelityVersion.RULES.md) says which producers carry a block and what a version 2 recording can still be continued.

## Phase 4 — GM and player experience

- The GM chooses battle rules when creating a campaign or later, reviews changes, saves or cancels, resets one choice, and confirms a reset of all. The screen states which battles are affected. Default campaigns need no extra setup.
- A preset is a named local template with a format version, pinned default identity and validated overrides. Applying it replaces the draft after a difference review; only saving the campaign publishes it. If presets are ever shared, validate imported data before preview.
- Readiness, pre-battle, battle details and replay use one read-only **Battle rules** summary with the version, changed count, default and effective values. With no changes it says “Using defaults”. It tells a future campaign edit apart from the rules of the current battle.
- Players get the summary without editing controls, and never see unpublished drafts. Controls are labelled and work by keyboard; errors are announced and focus returns after a reset.

## Phase 5 — compatibility and cutover

### Shared review and older saves

- **GM access.** The [campaign source](../packages/server/src/lib/campaign/authority/sharedCampaignRules.ts) checks the actor, current GM seat, live host and durable campaign state when it commits `SetHouseRules`. Imports, guest approvals, direct writes and tactical seats cannot authorize an edit.
- **Player review.** Players see the saved version and effective differences in the lobby. A [review](../packages/server/src/services/campaignPersistence/CampaignRuleReviews.ts) belongs to the active participant and the current selection. An unrelated save keeps it. A change to the settings requires everyone to review again, even when the GM restores earlier values. Drafts and preset names stay private.
- **Launch and retry.** The [co-op launch](../packages/server/src/lib/multiplayer/server/coopMissionCreate.ts) binds the selection, scenario flags, units and mission to the accepted request, and checks again after preparation. An authenticated retry can recover that match after a lost reply; an incompatible retry cannot replace it. An ordinary [encounter](../packages/server/src/lib/campaign/authority/encounterRules.ts) resolves the campaign from the saved forces and refuses conflicting assignments.
- **In play.** [Hosted matches](../packages/server/src/lib/multiplayer/server/ServerMatchHostBootstrap.ts) record the server match ID and use the host's dice, including opponent rolls. Reconnect, restart and rewind use the recorded inputs. A partial viewer log does not authorize continuation.
- **Older campaigns.** The [offline rehearsal](../packages/server/src/services/persistence/cutover/rehearsal/README.md) keeps active choices. A verified match across the supported historical comparisons allows a single v1 pin. A difference or unknown behavior leaves a persistent GM decision; the GM can cancel and return later, and new launches wait until it is saved. A browser-only campaign needs an authorized adoption before it can join the switch.

Campaign revision, preset version, storage schema and replay version are separate numbers. Switching live data follows [the cutover rules](../packages/server/src/services/persistence/cutover/RULES.md) and needs `activationReady` for every supplied set.

## Changing a rule

What is still open is in [Open Work](OPEN-WORK.md). Record a failing example before each correction, verify refactors separately and show that dropping one setting breaks the end-to-end check. Keep old recordings and explain any changed digest before deciding on it.

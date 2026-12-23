# Solo campaign battle

@spec openspec/specs/campaign-combat-loop/spec.md
@spec openspec/specs/campaign-unit-combat-state/spec.md
@spec openspec/specs/encounter-system/spec.md
@spec openspec/specs/game-engine-orchestration/spec.md
@spec openspec/specs/game-session-management/spec.md

## Review and launch

The [operations desk](soloOperations.ts) reads the authenticated campaign, open operation and history in one SQLite snapshot. The [offer reader](soloOffers.ts) generates terms for the current campaign date and mission count. [Preparing a review](soloOperationReview.ts) accepts a current offer, records a pending mission, stages an encounter with two forces and records the review together. A campaign can hold one open operation until withdrawal or settlement. Each side fields the same number of units. The [formation and map check](soloDeploymentCapacity.ts) uses the actual placement algorithm.

The [source service](soloEncounter.ts) accepts an owner credential and identifiers. Preview verifies the active mission, scenario, selected force, pilot assignments, readiness and assigned construction copies. It returns the pinned settings, differences and existing scenario flags. The campaign head, effective settings, roster and scenario have independent checks. Preparation can take time, so the service reads them again inside the launch transaction. The transaction records the actual opening and links the encounter. An exact retry rechecks access and the request fingerprint first.

The [scenario service](soloScenario.ts) binds a new encounter to the campaign, active mission and scenario when the owner creates it. An encounter ID in a saved mission list cannot establish that binding. A scenario, roster unit or pilot on either side of a live match cannot deploy twice in that campaign. The opponent cannot claim any of the campaign's units or pilots, including reserves. Completion releases the deployment for headless play. A workspace keeps its open operation until the result is applied. Deleting a campaign with an active battle is refused.

A new workspace launch must match the [open review](soloReviewedLaunch.ts) on both sides of asynchronous preparation. A rules edit requires a fresh review of the current values. Changed forces or a changed scenario require cancellation. [Withdrawal](soloOperationWithdrawal.ts) checks the stored fingerprints of the persisted encounter, forces and slots, and opposing pilots and their related rows. It keeps edited, shared or unproved records. An unlaunched encounter retained under the exact scenario binding is detached. Launched operations cannot be withdrawn. Settlement retains the encounter and opposing vault records.

The current path takes two persisted forces, a south deployment against a north deployment, a supported terrain preset and elimination or a turn limit. Only a recorded turn limit can produce a turn-limit outcome. An open-ended simulation can checkpoint an active match. Fighting the same scenario again requires a new encounter. The [scenario seed](../fastForward/deriveBattleSeed.ts) stays fixed for that campaign seed and scenario ID. Repeating the same choices can repeat the dice.

[The deployment reader](soloDeployment.ts) binds campaign units to session IDs once. A Ready unit with no combat history starts at its assigned construction limits, with full bins, zero heat and the roster pilot's current wounds. A damaged unit needs its saved condition. The opening records remaining armor, internal structure, end heat, pilot wounds and ammunition by mounted bin. Vehicle and aerospace damage models use the same current points. The construction limits remain available separately. Missing locations, conflicting limits, destroyed locations and destroyed components that this path cannot represent prevent launch.

## Play, visibility and recovery

[Player actions](campaignAction.ts) and [automated choices](campaignAutomation.ts) pass through [one decision path](campaignBattle.ts). The engine resolves each accepted command on a scratch session. Rejections consume no combat dice. Choices use a deterministic stream per accepted command. A locked declaration can become invalid because of an earlier result in the same phase. Keep its diagnostic only when advancing the locked weapon phase also produces a phase change or game end. Refuse an illegal new declaration before saving anything. The opening records the combat seed. Each batch records its dice on its first event. Match identity, sequence and a logical clock make the recorded events reproducible.

The [player view](soloPlayerView.ts) and multiplayer wire share [sealed choice filtering](../../gameplay/sealedChoices.ts). Only visible events contribute to the displayed state. The public copy omits the seed, private roll batches, command history and opposing combat profiles. A completed match includes the verified initial state for replay.

An event prefix is sufficient for review. Resumable points are the start and the end of each accepted command. The private save retains combat profiles and the unit manifest. Recovery verifies the record, reconstructs the dice cursor and checks unknown histories by replaying the accepted batches through the same engine. Rewind returns a separate branch with the original opening. Play compares the previous save digest inside the write transaction. A stale action requires a reload. The terminal save and encounter completion commit together. Live recovery and inspection of copied stores use the [same encounter check](soloEncounterLink.ts). A present encounter must identify the saved match and agree with its state, even after settlement. Only a completed history survives removal of the encounter row. The outcome derives from the completed log and the original roster manifest. The [verification cache](soloHistoryCache.ts) keeps one digest per match for up to 16 matches per database handle. A warm read still checks the saved content, source, match identity and encounter linkage. No credential or mutable session enters that cache.

## Settlement

[Apply](soloSettlement.ts) takes an owner and match ID. It reopens the completed record and checks the campaign ledger and receipt. [The planner](planSoloSettlement.ts) matches the opening condition, assigned design and roster, then uses the [shared outcome and award calculations](../processors/RULES.md). Each deployed player pilot must be attributable. The source commits pilot records, the campaign, any journal checkpoint, operation closure and the receipt together. Retrying returns that receipt, even after a later battle.

Rear armor stays distinct from front armor. Where the engine mirrors structure into a rear armor arc, the campaign retains only the construction's structure locations. The next deployment uses the remaining values. [Outstanding repair work](../repair/RULES.md) covers only its original deficit. The desk shows combat condition, missions, payments, salvage and outstanding work without advancing a day.

Between operations, the owner can accept [recovery orders](../recovery/RULES.md) or redeploy an eligible machine as it stands. The [custom design journey](__tests__/soloCustomRedeployment.test.ts) reopens the same assigned revision after a later library edit. [Field care](__tests__/soloFieldCare.test.ts) follows a wounded pilot through a second settlement.

See [the reviewed journey](__tests__/soloOperations.test.ts), [cancellation](__tests__/soloOperationCancel.test.ts), [a casualty](__tests__/soloCasualty.test.ts), [two deployments with damage](__tests__/soloDamagedRedeployment.test.ts), [locked resolution](__tests__/soloResolution.test.ts) and [retries](__tests__/soloSettlement.test.ts).

See [event and command checks](__tests__/campaignBattle.test.ts), [deployment races](__tests__/soloEncounterAuthority.test.ts), [pilot identity](__tests__/soloPilotIdentity.test.ts), [starting condition](../../../utils/gameplay/__tests__/campaignCondition.test.ts) and [play through a restart](__tests__/soloEncounter.test.ts).

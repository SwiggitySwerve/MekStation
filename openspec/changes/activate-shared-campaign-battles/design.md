# Shared battles and conversion

## What a launch commits

The campaign owns future battle settings. A match owns the opening that its participants accepted. The campaign revision, the selection revision, the preset version and the replay producer identify different things. A later campaign save cannot reinterpret the opening.

- The [shared source](../../../src/lib/campaign/authority/sharedCampaignRules.ts) uses the campaign command and the host's serialization boundary. It checks the live host, source instance, journal head and active seat when it handles the request. Editing requires the GM seat. A guest approval, an imported record and a tactical seat cannot establish that authority.
- Each participant reviews the delivered public selection in their own active seat. An unrelated campaign write can leave that review current. A new selection requires new reviews. The source checks again after asynchronous preparation, when it can still refuse the launch without starting a match.
- An authenticated retry first looks for a previously accepted mission. A retry with the same inputs can recover its match after a lost reply or another edit. A different request cannot take that match. Campaign and battle journals keep their own transactions. A partial link needs the original identifiers and a retry.
- The [encounter preparation path](../../../src/components/gameplay/pages/preBattle/prepareEncounterBattle.ts) supplies the preview and local launch. The campaign and mission survive the trip back from both preview and setup. A saved edit followed by a failed reload suspends editing and launch until a read succeeds.
- The [assigned design](../../../src/lib/campaign/customizer/campaignRefitAssignedDesign.ts) sets the refit baseline. An unsupported design or an applied configuration the editor cannot reproduce causes a refusal. In play, the record sheet and attack preview use the same live weapon, heat and damage facts.

## Recorded and private inputs

[Version 3](../../../src/types/gameplay/ReplayFidelityVersion.RULES.md) requires a complete, validated opening. The reader and the negotiated maximum moved first. New creation paths record the seed, flags, effective rules and initial placement. Recorded positions and conditions win on reopen. Standalone games use the supported default. Campaign battles need an authorized selection.

[Local sessions](../../../src/engine/RULES.md) keep the evidence for dice and AI draws at batch boundaries. They can continue from a complete, verified record. Hosted rolls use the host's own dice source. Hosted matches use the server ID for new event envelopes and refuse browser recording fields on the wire. A filtered viewer may have sequence gaps and receives no private continuation authority.

Older recordings retain their event bytes, IDs and version. Two historical builds shared producer 2 while calculating uncovered hull-down differently. The producer alone cannot establish continuation. A reader may review a historical log while the rehearsal blocks an active battle without sufficient proof. Rewind inspection and restart use the same check for a chain of replacements from generation one. An unexplained cut cannot authorize continuation.

## Conversion boundary

The [rehearsal](../../../src/services/persistence/cutover/rehearsal/README.md) takes an explicit inventory of stopped copies. It validates and backs them up, independently restores a control and stages a second copy. Only the staged campaign database accepts conversion writes. The program records each decision and checks exactly which rows changed. It reopens the stage and repeats the operation without new historical evidence. It checks the inputs, backup, restore and carried stores again.

Verified observations have to identify the source, campaign, build and original payload. Exact agreement across the supported comparisons permits a single v1 pin. A discrepancy or an unknown source leaves a visible choice for the GM. Existing selections, replicas and historical battles retain their identities. An unclaimed source or browser-only campaign blocks the rehearsal. A copied solo battle also needs its launch, review, assigned construction, career and settlement evidence to agree where applicable.

The report separates a reconciliation with no blocking findings from readiness to activate the supplied set. Pending decisions prevent activation. Unlisted profiles, external catalogs and unsupported backups require their own inventory. A code merge does not switch player data. A live cutover needs a new write stop, verified backup, complete reconciliation and an explicit operational decision. Preserve the original stores for rollback.

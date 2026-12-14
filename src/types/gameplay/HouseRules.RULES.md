# Solo battle choices

@spec openspec/specs/campaign-presets/spec.md

The two keys in `MEKSTATION_V1.definitions` are the IDs for controls, sparse campaign overrides and recorded values. A draft has no revision. The authority assigns revision 1 to the first selection and advances it only for a change. Zero is an explicit penalty. Reset means omission. Unknown inputs fail as a whole. Review hashes the pinned identity and effective values, independently of the campaign write token and rules revision.

The measured defaults are local decisions. See [the worked shots](../../../openspec/planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings). At MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, `ComputeAttackerToHitMods.java:424–430` omits the BattleMech penalty and `LosEffects.java:1142–1157` and `ComputeTerrainMods.java:155,287–291` add both cover terms. These are selectable alternatives. The existing four TacOps controls govern sight, leg damage, trip attacks and grappling. None aliases a typed rule. Opaque flags and terrain identifiers stay separate.

Neither the preset subsystem nor scenario patches can select the historical calculation. A historical flag never acquires a typed meaning during review.

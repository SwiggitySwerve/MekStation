# Target cover and hull-down defense

[The cover resolver](targetCoverDefense.ts) supplies the modifier rows for ranged attacks and map projections. [BattleMech eligibility](../terrainCover.ts) excludes explicit non-BattleMech types, prone targets and targets marked ineligible. Missing legacy classification fields retain the BattleMech defaults.

| Eligible BattleMech target               | `replace` (MekStation v1 default) | `stack`                           |
| ---------------------------------------- | --------------------------------- | --------------------------------- |
| No qualifying cover, including hull-down | 0                                 | 0                                 |
| Ordinary partial cover                   | +1                                | +1                                |
| Hull-down with partial cover             | +2 hull-down                      | +1 partial cover and +2 hull-down |

Both choices preserve actual cover for hit location. When hull-down replaces ordinary cover, the map retains `partialCover: true`, sets the ordinary cover modifier to zero and removes its trailing ` (+1)` label. An ineligible target has no BattleMech cover, modifier or reason. Vehicles and a QuadVee in vehicle mode have their own posture and arc rules.

At [pinned MegaMek](../../../../../../config/reference-policy/derivation.json) `48fcb2f64a1b3f2d575707ce5653dad64927b587`, `PartialCover.java:62–64` and `ComputeTerrainMods.java:283–291` give the eligibility and cover requirements. `LosEffects.java:1142–1157` and `ComputeTerrainMods.java:155,287–291` add both terms. The [MekStation v1 default](../../../../../../docs/CAMPAIGN-HOUSE-RULES.md#first-two-settings) deliberately replaces the ordinary term. See `ComputeTerrainMods.java:294–308` for vehicles.

A trench is MegaMek's fortified hex. `trenchCoverModifier` adds +2 for infantry and battle armor in it, whatever their cover, except against flamers and area-effect weapons (`ComputeTerrainMods.java:211-237`, `:421-428`). It gives nothing to any other unit. The [trench checks](../../../engine/__tests__/infantryTrench.test.ts) compare the order, the preview and both computer players.

Only the [verified historical reader](../battleOpening.ts) selects the original interactive behavior at `d5b4184e848829c6f087996691178522d7d90f72`. That build applied +2 for posture alone (`toHit/calculate.ts:185–193`) and left leg hits unchanged (`gameSessionAttackResolution.hit.ts:116–137`). The historical value is unavailable as a campaign setting.

See the [modifier checks](__tests__/campaignRules.test.ts) and [hit-location checks](../__tests__/gameSessionAttackResolution.coverAndHullDown.test.ts).

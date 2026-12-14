## Context

A complete comparison needs the source design, the installed components and the rounding convention for its family. The same scalar can describe different things, such as the carrying weight of infantry and the maximum allowed mass of a suit. Battle Value alone cannot detect a lost component whose value is zero.

## Decisions

1. Decode the source once per calculation. Use pure family rules for the additive terms, preserve their units and round at the same stage as the verifier. Share the result between both comparison modes. Use the reference only on the comparison side.
2. Keep independent fields available when one calculation cannot run. An unknown mount prevents certification of its total. It need not erase a known location count. Distinguish a source parse error from an unsupported term.
3. Apply the overweight allowance according to the verifier that handles the unit. A fixed-wing support vehicle uses the tank option even when a handler shares code with fighters.
4. Include unit-specific turns and standing up in paths and cache keys. Charge a turn from the state at that step.
5. AI chooses an action. The same code responsible for resolving a player action derives distance, terrain, posture and pilot modifiers. Retain the existing MekStation defaults and keep the two known differences from MegaMek explicit.

## Numerical decisions

Preserve the source design, the sum of installed components, the verifier's result and the local capacity balance separately. A formatter never feeds a calculation. A design of 4.999 tons stays below the small support vehicle threshold even if a two-decimal label would read 5.00. Use kilograms for the native readout in that case.

The following rules refer to MegaMek `48fcb2f64a1b`. The pinned revisions live in `config/reference-policy/derivation.json`.

| Stage | How to calculate it | Source |
| --- | --- | --- |
| Component | Use the component's own rule. Keep nearest, ceiling and floor distinct. The configured increments are 1, 0.5, 0.25, 0.1 and 0.001 tons. | `Ceil.java:37–42`, `TestEntity.java:339–357` |
| Component with a gram step | Round to the nearest gram before applying the specified ceiling. For the local calculation divide integer grams by the increment in grams. A conversion through fractional tons can make 2,007 kg look slightly heavier and charge an extra kg. | `RoundWeight.java:48–76,92–96,119–121` |
| Standard verifier | Add the rule-priced components. Round once to the nearest kg, then up to a half ton for ton-standard units. Apply the verifier's allowance separately. | `TestEntity.java:993–1032,1078–1093,2069–2078` |
| Support vehicle | Include fuel. Small support vehicles round to grams and then up to kg. Larger ones use a direct half-ton ceiling. A component can have a different increment, including patchwork armor on small vehicles. | `TestSupportVehicle.java:756–775`, `TestEntity.java:600–616,1017–1021` |
| Battle Armor and ProtoMechs | Round each suit to the nearest kg before summing. Keep the squad allowance separate from the individual limit. ProtoMechs round their own mass to the nearest kg. | `TestBattleArmor.java:1033–1062,1293–1314`, `TestProtoMek.java:170–172` |
| Conventional infantry | Keep the calculated mass and the half-ton carrying weight. A derived carrying weight is not an independent chassis limit. | `TestInfantry.java:176–307,538–552` |
| Battle Value | Apply each formula's own rounding. For example the speed factor rounds to hundredths and the base value rounds to an integer before adjustments. Keep tonnage rounding out of these operations. | `BVCalculator.java:1129–1136,1166–1181,1253–1254,1279–1282` |

### Where MekStation deliberately differs

MegaMekLab `62bf19360382` uses the verifier result plus unallocated ammunition in its general status bar (`StatusBar.java:182–203`). MekStation measures installed mass and capacity separately, then subtracts those measured operands. The default increment is 0.01 ton. Battle Armor, ProtoMechs and support vehicles below 5 tons, including fixed-wing support, use whole kilograms. The original design mass selects the support class even when the load crosses the boundary. A 5-ton support design uses hundredths. See MegaMek `48fcb2f64`, `RoundWeight.java:90–96`, `EntityWeightClass.java:76,333–391` and `FixedWingSupport.java:57,131–133`.

Apply the family construction rule first, including the small support vehicle ceiling. Round the finished operands once at the selected precision, with decimal ties away from zero. The editor, validator and save check use the same balance. The allowance affects legality only. The squad allowance never increases a suit limit. A zero-kilogram ProtoMech arm limit rejects even one kilogram. Missing or invalid mass cannot establish a legal design.

For example, the SM1A tank has 49.75 tons installed on a 50 ton chassis. The native verifier returns 50 tons. MekStation shows 0.25 ton remaining. Charging the native final ceiling locally would hide usable space. In the other direction, a strict 50 ton design at 50.004 tons reads 50.00 locally but the standard verifier returns 50.5. At 50.005 the local result is 50.01. Keep both measurements available and identify any decision that differs. A local pass does not establish compatibility with the native verifier.

Keep raw Java ceilings reproducible for comparison. Only correct numerical noise at the relevant boundary in local calculations. A gram above a gram-based ceiling must survive. Never subtract a blanket epsilon, round each ingredient to hundredths, or feed a display value into a subsequent formula.

The optional calculation audit records each observed value and rule together with its inputs and unit. Reconstruct intermediate steps independently where the source exposes enough detail. Distinguish exact matches, representation error and intentional rounding from invalid data, missing facts and disagreements. Record the first unexplained change even if later terms cancel it. A locally reconstructed value alone provides no independent evidence about an upstream rule. Compare raw native terms and quantities before testing the local balance. Record the increment for each comparison and report how many whole-unit overweight decisions change when the measured allowance stays fixed. Exclude conventional infantry and identify incomplete comparisons. This comparison cannot certify a separate per-suit limit.

## Verification and recovery

Compare all pinned families. Inspect the first differing fact for each failure. Test synthetic edits beside real sources and alter each sensitive rule temporarily to check that its test fails. Compare historical replay and seeded continuation separately. Stop on a changed digest and establish its cause before deciding whether the behavior is acceptable. Keep unsupported comparisons in the report.


## Library and battle boundaries

Use the stored family to select an editor. The active vault export reads the same store as a library save. Capital designs have an immutable view scoped to a tab. Closing it releases the view. There is no editable draft for a read-only design. Aircraft engine rating and individual suit mass are derived again after applying edited construction inputs. Preserve an unknown suit mass as JSON null. Legacy infantry needs a source-backed upgrade before calculating carrying weight or BV. Preserve a clear that is distinguishable from an old empty default.

Use [library writer version 7](../../../src/stores/unitSaveState.rules.md#writer-version-bump-policy) for the recovered equipment IDs, mixed-tech labels and vehicle fields. Read old receipts in place. Check unchanged drafts and real edits separately against their captured bytes. A successful comparison must account for each changed field even when the total BV is unchanged.

Keep published rules separate from bot preferences. The bot ranks available plans using the existing linear utility. Only the selected mounts receive a proposed trajectory. An elected spotter, movement, terrain and legal firing arcs affect the estimate. The authority validates the declaration anew. The runner and the session use the same sight calculation. An implicit, board-only estimate cannot certify a spotter. The [integrated audit](../../../docs/audits/2026-12-12-mekstation-direction.md#movement-declaration-and-replay-decision) records the generated-game decision and replay limits.

Use the combat unit's own movement and flight state for each shot. A Small Craft that is still landing can have altitude zero. The represented flight mode still matters. The grounded Small Craft modifier applies only on a ground map with an established aerospace state and a completed landing. See MegaMek `48fcb2f64a1b`, `ComputeTargetToHitMods.java:313–319`, `Entity.java:15944–15948` and `IAero.java:945–979`.

Apply a covered leg hit to the identified terrain feature using its current strength. Each later hit reads the preceding terrain events. The session commits the new board only with the attack batch. The runner owns a separate mutable board. Vehicle and aerospace damage resolution produces an ordered batch that each engine applies to its own state.

### Preserve mount identity through save and play

Resolve a BattleMech's [rear and turret markers](../../specs/battle-value-system/spec.md#requirement-offensive-battle-value) before comparing front and rear totals. A generic mixed-tech list can name two different mounts alike. Use the resolved tech base, source cells and the catalog's native-name routes. A saved rear flag survives a plain cell name. A legacy false default cannot erase an assigned rear cell.

Keep the source label in the calculation trace and use the placed mount's ID to select the variant. A complete native group can correct a summary that names its other-tech counterpart. A shared prototype keeps one identity even with a `CL` prefix. Recover an omitted rear flag only from that mount's own matching cells. The editor and writer use the same [catalog naming rule](../../../src/services/units/unitLoaderService/criticalSlotEquipment.RULES.md#mixed-tech-identity) to preserve distinct variants through a save. This uses existing cells and fields.

Compare the individual BattleMech terms across a save. Group by mount number and location before comparing the value. Report a changed identifier separately. The [reopen measurement](../../../scripts/runtime-roundtrip/README.md) records value changes even when the total still balances, as it did for the Black Lanner F and Linebacker I. A matching value does not establish which slots were linked. Check those independently for multiple arrays and split mounts. See MegaMek `48fcb2f64a1b`, `MekFileParser.java:895–948`, `BVCalculator.java:807–816` and `MekBVCalculator.java:196–198,238–254`.

Resolve an attack in two steps. First check eligibility for each selected mount, including its requested [trajectory](../../specs/indirect-fire-system/spec.md#requirement-indirect-fire-los-validation). Then calculate [each surviving mount's number](../../specs/to-hit-resolution/spec.md#requirement-range-bracket-modifiers). The order of selection must not transfer a bracket, minimum range, C3 benefit, infantry modifier or turret penalty between mounts. Retain the volley summary and read older shared results as recorded. A turn's [pivot](../../specs/firing-arc-calculation/spec.md#requirement-vehicle-chin-turret-pivot-penalty) comes from the log. A recovered session needs no extra turn-reset event.

Use [occupied hexes](../../../src/utils/gameplay/lineOfSight.RULES.md) separately for distance, sight and arc. Use the selected line's actual endpoint elevations for cover. Calculate [glancing damage](../../specs/quirk-combat-integration/spec.md#requirement-defensive-quirk--low-profile) before transferring a covered hit. An intervening ship uses its own [damage path](../../../src/utils/gameplay/aerospace/groundedDropshipHit.RULES.md). Keep a missing hull or missing firing position explicit. A regular aircraft can use its recorded incoming arc without reconstructing the shooter.

The map, planning panel, composer and command preview use the same viewer-known units. The authority validates against the full board. [Event filtering](../../specs/fog-of-war/spec.md#requirement-event-redaction-rules) protects the shooter from observers who only know the target. A partial aerospace hit cannot populate a client's hull state from an arc label.

The [ProtoMech combat](../../specs/combat-resolution/spec.md#requirement-protomech-combat-dispatch) and [unit state](../../specs/protomech-unit-system/spec.md#requirement-protomech-combat-state) deltas modify existing requirements in place. The combat state has one Legs location. The older editor's split leg fields cannot seed combat without conversion. Skirmish admission, glider effects and additional arm and main-gun restrictions remain outside the measured combat cases.

### Review and continuation

For new standalone recordings, write the actual facing and applied damage on a fall. Omit a declaration whose target number cannot be represented and retain the refusal. Existing replay versions keep their readers. Review tools show only events through the selected sequence. Rewinding releases effects beyond the cursor while retaining the viewer's original fog decisions.

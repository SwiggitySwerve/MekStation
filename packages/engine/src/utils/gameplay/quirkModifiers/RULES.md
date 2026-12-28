# Quirk identity and combat effects

`catalog.ts` owns unit-quirk ids and membership through `hasQuirk`. Unit
modifier helpers call that contract. Preserve unknown ids and legacy save
keys; recognize native ids at lookup without rewriting saved data or adding
a modifier twice when both spellings occur. Per-mount weapon quirks retain
their distinct ids and membership scope.

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
`OptionsConstants.java:72-74,135-137` names native targeting ids.
`Entity.java:12721-12781` applies -1 Improved / +1 Poor Targeting in the
matching short, medium or long bracket; independent checks cancel when both
are present. Native ids are recognized at lookup only. Parsers and converters
carry native data; they do not own runtime modifier rules.

## Explicit Hard Pilot

Native `hard_pilot` (`OptionsConstants.java:123` at the same pin) and saved
`hard_to_pilot` share membership without double counting. The explicit quirk
adds +1 only when native DNI is inactive, following
[Entity.java:8939-8946](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/units/Entity.java#L8939).
`pilotingQuirks.ts` consumes public `@/lib/spa/neuralInterface.hasActiveDNI`;
the SPA owner alone interprets mode, implants and verified hardware
(`Entity.java:13365-13379`, `NeuralInterfaceMode.java:102-119,151-158`).
The PSR boundary forwards actual session mode/hardware retained by replay.
Missing mode remains inactive; the represented jack-in flag does not replace
native context. BVDNI qualifies even though its represented PSR bonus is zero.
EI and BA NIU do not establish DNI activity or cockpit hardware.

Not covered: DNI-induced Hard Pilot
synthesis (`Entity.java:15675-15693`), higher-level mode authoring and AirMek
landing PSRs.

## Easy Pilot identity

`OptionsConstants.java:62` names `easy_pilot`. Resolve it through the same
membership owner, retaining the `easy_to_pilot` saved key. This is a unit
design quirk, not a pilot SPA.
`Entity.java:9989-9995` gates Easy Pilot terrain relief to base piloting >3;
`TWGameManager.java:17878-17888` applies that same gate to damage PSRs.
Both native Easy and Hard identities coexist; the explicit Hard exception
uses the public native DNI owner and actual session inputs.

## Weapon cooling

`weaponQuirks.ts` owns `getWeaponCoolingHeatModifier`; interactive heat and
autonomous heat phases both consume its delta through their existing calls.
At the same MegaMek pin,
[WeaponMounted.java:167-178](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/equipment/WeaponMounted.java#L167)
first applies Improved Cooling as `max(1, heat - 1)`, then independently adds
1 for Poor Cooling and 2 for No Cooling. The floor applies before additions;
No Cooling is not a multiplier. `WeaponQuirks.java:81-83` and
`OptionsConstants.java:106-108` register the native ids.

Native `imp_cooling` and saved `improved_cooling` are one boolean flag here;
duplicates and both spellings together do not multiply it. Unknown near ids
do not match. Consumers keep their outer zero clamp and per-fired-
weapon summation. Not covered: changing heat sinks or firing modes, and complete
weapon-quirk parity. The catalog adapter (`CompendiumAdapter.equipment.ts`), not
this helper, binds source critical slots to runtime weapon ids.

## Native Weak Legs

`getWeakLegsCriticalLocations` owns native `weak_legs` membership and the
extra critical-check requests. At the same pin,
[TWGameManager.java:12869-12872](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L12869-L12872)
requests a normal critical determination after kick damage, at the actual
kicked location even if armor remains. This is neither a critical modifier
nor a forced hit. A low determination roll can produce no critical.

[TWGameManager.java:17207-17217](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L17207-L17217)
checks a successful DFA attacker's left leg, then right leg. A quad also
checks left arm, then right arm: all four checks, in that order. The miss
branch returns before these checks. Source metadata, family and `isQuad`
already travel in GameCreated and replay; no construction inference is added.
The target owns the kick quirk and the attacker owns the DFA quirk. Duplicate
ids do not stack; unknown or differently cased ids do not match.

Session and runner consume this owner after the relevant damage. Normal
determinations reuse the critical resolver, existing component/event owners,
and injected dice. Critical limb/head loss uses one shared event
adapter so the zero-damage location removal also survives replay; the extra
check does not invent another physical damage amount.

Broader physical critical-system and ammunition-explosion consequence
gaps remain; this is not full critical-system or quirk parity.

## Native Prototype and Poor Workmanship: critical rolls

At the same pin, `Quirks.java:167-168` registers `poor_work` and `prototype`.
[TWGameManager.java:23254-23259](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L23254-L23259)
adds +1 and +2 to `critMod` for the damaged unit in `criticalEntity`, before the
vehicle (`criticalTank`), aircraft (`criticalAero`) or 'Mech and ProtoMech
roll. `getCriticalRollQuirkModifier` owns both through exact native membership; duplicate ids do not stack and near ids are not aliases.

`criticalHitResolution/criticalRollModifier.ts` adds them for every cause,
together with the -2 of Anti-Penetrative Ablation armor while the location has
armor left (:23261-23264), the +2 of an IndustrialMech and the -1 of a location
of reinforced structure (:23292-23301). The BattleMech resolver asks it itself and its
callers must name the struck unit; vehicles and ProtoMechs ask it where they
roll. Two rolls go past
`criticalEntity` and have no quirks: the one of a vehicle standing in a fire
(`criticalTank`, :17645; `unitsInFire.ts` takes the quirks off again) and all
those of a damaged aircraft (`criticalAero`, :23105-23140), the only ones an
aircraft makes here. Low Profile glancing damage stays halved; its -2
critical-table modifier cancels Prototype's +2. The critical owner still decides
the count and slot effects. Forced-single checks, including the existing armored
TAC path, bypass the determination roll and retain their count.

## Native Anti-Air

At the same pin, `Quirks.java:75` registers `anti_air`
(`OptionsConstants.java:44`).
[ComputeAbilityMods.java:64-68](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/actions/compute/ComputeAbilityMods.java#L64-L68)
adds -2 when the attacking unit has that quirk and the Entity target satisfies
`isAirborneVTOLorWIGE() || isAirborne()`. `calculateAntiAirQuirkModifier` owns
that numerical effect. Membership is boolean: repeated ids apply it once;
unknown, differently cased and near-match ids do not create new aliases.
The target's own Anti-Air quirk does not grant the attacker a benefit.

The modifier consumes `target.isAirborne` from the shared native
`combatAirborne.ts` owner. That owner interprets transported
flight lifecycle, altitude/elevation, destruction and existing building/bridge
terrain; see `../combatAirborne.RULES.md`. No quirk helper duplicates those
predicates or infers flight from chassis/family. Missing native state remains
unqualified. Direct public to-hit callers must supply that established fact.
Normal range/movement, other unit/weapon quirks and outer to-hit clamping are
unaffected. Other family airborne mappings and other quirk gaps are open.

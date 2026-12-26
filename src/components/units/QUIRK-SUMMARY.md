# Quirk presentation

`UnitQuirkSummary` owns the quirk card. The unit detail pages, the
customizer and the battle record sheet use it. `quirkPresentation.ts` turns ids
and weapon keys into words.

Show each quirk's name and effect in plain words, with good and bad told apart
by strong colour and by the word. A suffix names the location (`:RT`), the
torso locations of a directional mount, or the years of Obsolete. A quirk
without an effect says so. An unknown id shows as itself. Keep order and
repeated values. Missing or empty data shows no card.

A weapon entry names the weapon and its location. A legacy name-only key shows
as it stands; never match it to a mount by name.

The battle record sheet passes the unit's state, so a battle played without
quirks shows none. The saved-detail parser omits a malformed `weaponQuirks` map
without changing saved data.

The customizer's `quirks/QuirkEditorCard` passes remove handlers and its add
controls to the same card: `DesignQuirksCard` for BattleMechs,
`FamilyQuirksCards` for combat vehicles and aircraft, and
`SmallUnitQuirksCards` for battle armor, infantry and ProtoMechs. In
`utils/serialization`, `designQuirkRules.ts` owns what is offered,
`quirkDetail.ts` the value a quirk carries, and `designQuirks.ts`,
`carriedWeaponQuirks.ts` (vehicles and aircraft) and `smallUnitQuirks.ts` what
is edited and saved.

BattleMechs, vehicles and aircraft add and remove unit and weapon quirks. A
weapon's quirks sit on its mount, so they move and leave with it. Battle armor
adds unit quirks only. Infantry and ProtoMechs are offered none: MegaMek allows
conventional infantry no quirk, and a ProtoMech fights in no battle or campaign
here. Small units remove any quirk they carry, and keep a weapon quirk when its
weapon is removed.

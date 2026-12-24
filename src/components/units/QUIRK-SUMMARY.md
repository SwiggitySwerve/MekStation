# Quirk presentation

`UnitQuirkSummary` owns the quirk card. The unit detail pages, the
customizer and the battle record sheet use it. `quirkPresentation.ts` turns ids
and weapon keys into words.

Show each quirk's name and effect in plain words, with good and bad told apart
by strong colour and by the word. A suffix such as `:RT` names the location. A
quirk without an effect says so. An unknown id shows as itself. Keep order and
repeated values. Missing or empty data shows no card.

A weapon entry names the weapon and its location. A legacy name-only key shows
as it stands; never match it to a mount by name.

The battle record sheet passes the unit's state, so a battle played without
quirks shows none. The saved-detail parser omits a malformed `weaponQuirks` map
without changing saved data.

The customizer's `quirks/QuirkEditorCard` passes remove handlers and its add
controls to the same card, for BattleMechs (`DesignQuirksCard`), combat
vehicles and aircraft (`FamilyQuirksCards`).
`utils/serialization/designQuirkRules.ts` owns what is offered and
`designQuirks.ts` what is edited and saved. Vehicles and aircraft edit unit
quirks only: their weapon quirks are listed and saved but have no effect in
battle. Battle armor, infantry and ProtoMechs keep the quirks they came with and
have no editor for them.

# Unit save state

`unitSaveState.ts` owns save-state types, transitions, receipt construction,
and comparisons against an editor baseline. It accepts plain values and does
not import a store, browser storage, serializers, routing, or UI.

## Independent facts

- Modification is `clean`, `modified`, or `unknown`. Missing persisted
  modification data is unknown; a consumer deciding whether to discard work
  must treat unknown conservatively.
- A browser draft is `pending`, `saved`, or `failed`. Only storage evidence
  establishes a completed write. A failed write can coexist with a successful
  library save.
- The library state is `none`, `matched`, `saved-older-writer`, `changed`, or `unknown`. All states except none
  carry the last confirmed receipt. Original source provenance is not a receipt
  and a receipt does not assert that its version is the latest server version.

The library comparison has one owner, `libraryState`. It decides in this order:

1. No receipt: none.
2. A receipt without a draft fingerprint: unknown, even when its library bytes
   match. Because this check runs first, an unknown receipt is deliberately not
   upgraded to saved-older-writer by rule 4.
3. Equal library bytes: matched.
4. Different library bytes on a receipt from an older writer (`writerVersion`
   below `LIBRARY_WRITER_VERSION`) with an unedited draft
   (`isModified === false`): saved-older-writer.
5. Different library bytes with equal draft content: saved-older-writer.
6. Anything else: the design changed.

Rule 4 relies on every path that changes editor state going through actions
that set `isModified`. A new path that changes state without setting it would
let a version-0 receipt read as saved-older-writer and hide the user's change.

No stored receipt, fingerprint algorithm or schema version is rewritten. The adapters pass
both current fingerprints to this owner. Renderers share the wording and Save
affordance from UnitSaveStatus; older-writer and unknown states never fall through
to Changed Since. The pinned canonical editable snapshot guards the mechanism's
limit: a future editor state-model change can move both fingerprints and classify
the old receipt as changed.

| Event                                   | Effect                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| Hydration                               | Read the existing metadata without creating successful receipts.                        |
| Unit changed or explicitly marked clean | Update modification and compare library content against the existing receipt.           |
| Browser write completed                 | Update only the browser-draft result.                                                   |
| Library save confirmed                  | Record the submitted content; compare current editor and library content independently. |
| Library save failed                     | Retain all existing facts.                                                              |

All event variants are handled exhaustively. A library completion records what
was submitted even if later edits arrived. No editor baseline means modified;
an absent legacy `draftFingerprint` must never be replaced with today's content
and presented as a confirmed saved baseline.

## Compatibility boundary

The persisted receipt is
`{ id, version, fingerprint, draftFingerprint?, writerVersion? }`.
`createUnitLibrarySaveReceipt`, the one receipt constructor (library saves and
versioned custom loads both use it), writes `writerVersion` from
`LIBRARY_WRITER_VERSION`. A receipt without it was written before versioning
and counts as 0; it is read as is and never rewritten. `isModified`, existing
storage keys, and Zustand envelopes remain readable. `SaveState` is an
aggregate over those facts, not a new persisted field.

### Writer version bump policy

Any change that makes the loader or the library writer recover or keep more
facts moves library fingerprints for units the user never edited. Such a
change bumps `LIBRARY_WRITER_VERSION` with it, so those receipts read
as saved-older-writer, not changed. Version 1 keeps the loaded BattleMech
quirks, weapon quirks and publication source. Version 2 keeps the
crit-only CASE and electronics mounts the loader recovers. Version 3
writes every current fixed-system cell in source-backed BattleMech saves.
Version 4 writes the primitive-cockpit walk MP (MegaMek
48fcb2f64 Mek.java:1720-1734) where earlier writers wrote rating / tonnage.
Version 5 keeps the loaded BattleMech's stored era while its year
is unedited, and its rules level, armor type and Patchwork armor types while
each is unedited. Version 6 writes the same fixed systems on a new design's
first save and on reopen. It preserves distributed myomer placements and
links to individual installations. It also keeps read-only source positions,
turret markers and explicit vehicle movement and armor values.

Version 7 preserves [mixed-tech cell names](../services/units/unitLoaderService/criticalSlotEquipment.RULES.md#mixed-tech-identity)
when two variants share a display name. The [vehicle writer](../utils/construction/vehicle/vehicleContractProjection.ts)
keeps the native equipment ID in the portable list and the resolved ID for
the editor. It preserves the installed engine and armor technology and
records `hasNoControlSystems` where the native loader reads it. Derived
crew and weight class do not establish an edit. See MegaMek `48fcb2f64`,
`Engine.java:1016–1101`, `BLKTankFile.java:143–151,268–274` and
`BLKVTOLFile.java:140–200`.

The same version writes native [manipulator IDs](../utils/construction/battlearmor/RULES.md#manipulators)
such as `BABattleClaw`. A [foot platoon](../utils/construction/infantry/RULES.md#legacy-infantry-and-native-kit-identity)
uses `Leg` and omits the armor kit ID when unequipped. See MegaMek
`48fcb2f64`, `MiscType.java:11551–11557`, `EntityMovementMode.java:279–280`
and `BLKInfantryFile.java:183–190`.

Version 8 writes a weapon quirk on a pod weapon under the weapon's bare name
(`LWG:0:ISMediumLaser`, not `…:OMNI`; MegaMek `48fcb2f64`,
`BLKFile.java:836-849`) and keeps it on reopen. It writes a squad's armor
technology from its tech base and armor, not from whether it was just saved.

Earlier receipts retain their original bytes. A missing draft fingerprint
gives `unknown`. With a draft fingerprint, an exact library match still
gives `matched`. If an older writer's library copy differs and the draft
is clean, show `saved-older-writer`. Otherwise compare the recorded and
current draft fingerprints to distinguish an unchanged draft from an edit.
Drafts without a source still compare implicit systems using their original
receipt bytes.

`unitSaveFingerprints.ts` owns canonical JSON and temporary equipment-ID
normalization. Its field-extension instructions are part of the persisted
fingerprint contract. The literal draft fixture was captured from the
implementation before extraction and must not be regenerated to make
a changed fingerprint pass.

## Adapters for the editable families

Mech fingerprints delegate to the original facade. Non-mech draft fingerprints
(`unitSaveStateAdapters.ts`, six editable store families)
reuse the existing field projections in `unitDraftPersistence.ts`, excluding
runtime identity, timestamps, modification/receipt metadata and cached BV. Mount
IDs and ammunition links use the same normalization owner as mech equipment.
Library comparisons use the existing family serializers. Their transport IDs
are validated before being removed from the comparison. Not every existing
writer is claimed to be routed through this owner.

All six factories use the additive receipt wrapper. An absent receipt adds no
field to a legacy draft. New persisted editable fields join their family's
projection once, following the undefined/absence rule in
`unitSaveFingerprints.ts`. In particular, a missing ProtoMech numeric armor type
stays undefined in the projection; the adapter supplies no Standard armor
default. Existing registry hydration/default behavior is retained.

### Reviewed loader shim: the legacy ProtoMech `Ultraheavy` chassis

Ultraheavy is a mass above 9 t, not a chassis (MegaMekLab 62bf193
`PMChassisView.java:205-207`), so the editor no longer stores
`chassisType: "Ultraheavy"`; a biped of any tonnage is `Biped`. Drafts and
library records saved earlier still say `Ultraheavy`. The compatibility
rule is:

- **Reading** maps the legacy value to `Biped` with the tonnage as saved
  (`readSavedProtoChassis`, used by draft hydration in
  `protoMechStoreRegistry.ts` and the library read in
  `smallUnitDefinitionMapper.ts`). The save schema still accepts the value.
- **Fingerprinting** projects a `Biped` above 9 t back to the label it was
  fingerprinted with (`legacyProtoChassisLabel`, in `normalizedEditor`'s
  ProtoMech case), so every stored draft and library fingerprint stays
  byte-identical. Quads and gliders were never relabelled.
- Stored fingerprints are never rewritten. The literals in
  `__tests__/fixtures/protomech-ultraheavy-legacy.json` were captured before
  the relabelling and must not be regenerated. A
  `Biped` above 9 t created by the old editor was impossible (its tonnage clamp
  was 2–9 t), so the projection cannot misread an old unit.

The library loader attaches receipts only after validated, versioned custom
loads. Canonical designs and read-only capital views acquire no receipt. UI
status readers and save-dialog completion writers adopt these adapters; the
adapters do not change editor mutation or undo behavior.

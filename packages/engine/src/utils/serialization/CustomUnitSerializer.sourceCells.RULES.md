# Source critical facts in custom BattleMech saves

A source-backed save writes every current fixed-system cell except engine
cells: getFixedSlotNames for the current selections owns the positions, and
MTFVocabulary's canonical token owns the spelling. Where the source cell at that
index has the same system identity and the frame (and, in the head and torsos,
the engine, gyro and cockpit) is unchanged, the source token is kept verbatim,
qualifiers included. The writer preserves native engine cells only while the
source engine, rating, frame, configuration, gyro and cockpit still describe the
current layout. Occupied mounted cells win over source systems.
Removed/replaced systems and equipment do not donate tokens or qualifiers,
except that a mount with the same equipment id in the same cells counts as the
source mount: removing a mount and re-adding it there inherits the source
(ARMORED) and (R) qualifiers, so a fresh build equals the original.
Context-free saves write only the arm actuators, under topology's names.

MTFVocabulary owns exact native system identities. equipmentResolution owns
token decorations and mounted identity resolution; its existing ammunition
source-token path uses the same identity check. The writer keeps existing mount
spelling, ammo tokens and positions, adding only the retained armored qualifier
and the current mount's rear marker. editableMechProjection's matchSourceMounts
alone decides which live mount is a source mount. Its key is the equipment id
plus the exact cells, never instanceId; facing is only a pairing preference
(same-facing pairs first), so a facing flip still matches and keeps (ARMORED).
The library fingerprint, which renames every instanceId, therefore writes the
same cells as the real save. It does not copy unrelated
raw grid cells.
It emits every current fixed cell from topology, spelled by MTFVocabulary.

This is transport, not engine placement or BV calculation. The topology owner
remains slotOperations/topology.ts. Old documents are not rebuilt on load.
In particular, preserving source XXL cells must not infer engine technology or
change the BV consumer: C1 owns retiring the side-torso cell-count inference.
A minimal older save loads exactly as stored and becomes complete on its next
save. The loader reads either spelling of a fixed cell as that system, never as
a mount, and typed fields alone choose the engine, gyro and cockpit.

## Context

The [unit sprite delta](specs/unit-sprite-system/spec.md) builds on the [artist mesh contract](../artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md). The pinned gallery contains independently simplified GLBs with paint and motion groups. Some prints combine the barrel and armor in one shell. The weapon material also marks areas on the feet and arms. A complete appearance identifies visible art, not a list of removable objects.

## Goals / Non-Goals

Measure the remaining gallery bodies without needing the artist's original files. Generate reproducible, inspectable inputs to the existing assembler. Preserve the reviewed models, user settings and visibility boundary. New pack production, unpublished approvals and rules changes are out of scope.

## Decisions

1. Work by Workshop reference ID, grouping all stock IDs with the same chassis and weight. Exclude a whole group when a reviewed mount already covers it. Check the exact selected print and both digests before fitting geometry. The gallery default is reproducible even when a group has no labeled appearance. A stock roster suggests where to look for a weapon but cannot prove what a sculpt depicts.
2. Keep operations in the miniature tools. An `IGalleryGeometry` carries the canonical configuration, physical sections, rigid flag, waist and cockpit. An `IStripResult` carries the surviving artist surfaces, measurements for each removal and diagnostics. A per-level `IChassisHardpointTable` carries the measured anchors and cuts. The shared validator distinguishes these candidates from manually prepared bodies. Storing hundreds of unreviewed tables in the app would allow them to be selected accidentally.
3. Derive seats from the actual mounting surface and use the existing weapon modules, frame math, launcher layout and damage assembler. Measure each detail level separately since simplification can change connectivity. Use configuration-specific legs and preserve the single motion group where the source is rigid. Avoid forcing quadrupeds into the biped hierarchy.
4. The local command uses one worker by default and accepts up to three. Each worker takes one body through mesh verification, removal, segmentation, attachment and assembly using the canonical equipment loader. Only the parent verifies results against the assigned appearance and writes them. The report follows gallery order. A worker exit or invalid result fails the command. A failed fit retains a body, level or design identifier. Produce labeled views and link their evidence from the report. There is no application state or new Zustand store.
5. A visual review remains necessary. A projection or ray can show that a replacement is attached, but cannot decide that the printed weapon is gone or a cut looks right. Keep the installed files, existing hardpoint fields and approvals intact. Correct the reviewed Wasp and Catapult C1 section cuts only where a lost section left or removed the wrong geometry. The gallery command never writes a prepared table or makes a candidate selectable.
6. A seat has a local origin, forward vector, up vector and scale; the scale places the hardware and never sizes a gun, whose size comes from the weapon size table and the mech's weight class. A measured gun also records its housing and muzzle plane. Where the opening is visible, preserve the launcher outline, well centers and rotation. Pair both meshes by location, face and distance. Check a real muzzle, plug and backing before using an independent axis. Keep dimensions from an envelope distinct from a verified barrel direction. A crowded housing or a nearby lip never narrows a gun; report the contact so that the seat can be moved. Disclose adjustments on the depicted stock fit.
7. Give an exact well count priority over a different rack and keep the intact assignments through damage. Derive alternate child frames and paired positions from approved assemblies only where a loadout has one consistent layout. A connection point holds one gun; a gun without a free point that can take it is left off and named. Existing stock assets and signatures remain authoritative for their reviewed appearances.
8. Use connected artist shells where separable. When a conversion split a limb at the waist, transfer a fragment only with evidence of contact and section ownership. A matched arm rim must retain its original faces, paint and normals, with a connected fist and forearm and no attachment to the remaining lower body. Keep open cuts and uncertain support in the report. A smooth cap alone cannot prove an anatomical cut.
9. The local viewer compares the same projection across the original, removal, stock, custom and damaged stages. A complete measurement requires the same unique stock instance, seat, style and measured source on both levels. A one-degree filter helps reviewers find turns and has no effect on pass counts. No automatic result grants release approval.
10. Measure the plate and the direction of the molded bores separately when their axes disagree. Keep a verified ledge behind the original face, including under a hanging tab. Replacements keep the one tube size of the table whatever the opening, honor prescribed row or column counts and report a rim they cannot clear. For flat housings, keep regular rows unless an alternative more than doubles the open area and follows a single measured notch or a balanced pattern. A larger radius on its own can produce a lopsided bank.
11. A matched pair of artist tools requires two distinct instances, one per forearm. Preserve the opposite tool on damage. When a different print supplies a bracket, require a unique source from the same group, corresponding attachment surfaces at both levels and a clear fit after ranged removal. Preserve the original artist geometry, record its rigid pose and any measured uniform scale, and validate the final section cuts. Bind the alternate fit to that variant only. Never count it as a removal from the selected stock print.

12. Treat a fixed review roster as a selection on validated inventory. Limit the available donor prints along with the loadouts. Preserve gallery order. Require explicit inclusion of the source design and never infer that a matching chassis name identifies the right frame.
13. Keep a separate stock-print review for designs with independent housings in an already reviewed group. Bind each recipe to both conversion digests and the source entry. Recover complete shells into the existing piece library. Measure the contact on each mesh and require corresponding axes before sharing a basis. Verify both restored and alternate hardware. Report a fit separately from the installed approval.

## Risks / Trade-offs

- Fused barrels, tiny details and shared prints can make weapon removal ambiguous. Record the location and keep the candidate out of live use.
- Simplified meshes can contain seams. Check the damage output, protected details, placement and surviving geometry at both levels. Include failed fits in the work list.
- The pinned release has fixed mounts. An offline proof through the production assembler can demonstrate geometry without making those models available in the running app.

## Migration Plan

Run the preparation tool against installed files in a separate output folder. Review the results before any separate decision to promote individual fits. No migration or rollback of user data is required.

## Open Questions

Artist review determines which uncertain placements require corrections to the source mesh or additional calibration.

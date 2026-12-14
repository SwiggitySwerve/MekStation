## Decisions

- Validate the family at the definition loader. Use the existing definition reference for lookup and retain a revision or immutable snapshot on assignment. A library copy gets the identity returned by the library. Its source remains provenance.
- Resolve each installation from the family’s own equipment and placement data. A critical slot can supply information absent from the movement summary. Reconcile both on load and serialize the edited state. Copying old slots over the draft would undo removals.
- Compare semantic values after a fresh load using the [serialization rules](../../specs/serialization-formats/spec.md). Equivalent era labels and location spellings can differ. Equal totals alone cannot prove preservation.
- Keep [instance identity](../../specs/campaign-instances/spec.md) separate from [condition](../../specs/campaign-unit-combat-state/spec.md). Resolve battle IDs through the launch manifest. Pinned maxima support repairs but cannot identify a design revision.

## Save and launch boundaries

The loader separates editable installations, read-only source cells and unresolved losses. Read-only cells retain their location, slot and spelling. A change of armor or structure retires the corresponding markers. Conflicting edits stop the library write. Drafts that lack the retained placements cannot promise to save them. Library writer version 6 distinguishes the new representation from earlier receipts. The [loader rules](../../../src/services/units/unitLoaderService/criticalSlotEquipment.RULES.md) describe the placement checks.

The version row supplies the library ID and revision. A historical payload may contain its editor tab ID. Override that ID when reading the row and leave the stored bytes intact. A missing or inconsistent revision cannot supply construction or new repair limits.

At launch, use the campaign ID and roster unit ID together. Browser launches ask the campaign server for the assigned design. Node fast-forward reads the same construction in SQLite before creating pilots or forces. Each instance keeps its own copy through adaptation. A force assignment keeps both IDs so its BV and tonnage follow the same design through a swap. Replacing or clearing the unit clears both IDs unless the replacement supplies a roster link.

The browser stores the roster separately from the campaign. A direct encounter link loads the campaign if either part is missing. A different live campaign or pending changes prevent this load. If the server supplies a roster, a matching campaign cache key alone cannot establish that the client holds both parts.

The [native installation rules](../../../src/services/units/unitLoaderService/RULES.md#native-installations-on-a-library-save) describe the distinction between editor placements and source rows. Vehicle jump movement remains explicit in the library. Battle setup projects zero to the existing combat default and refuses unsupported nonzero movement. The recorded construction parser stays unchanged.

The canonical index version describes the collection. It cannot prove which bytes a roster entry received. Store one server-owned construction per campaign and roster unit in SQLite. Capture from the server's own catalog or exact saved revision inside the campaign write transaction. Verify the identity and content on read. Do not copy client construction or treat the built-in placeholder version as proof. The library can still prune its own history. Campaign deletion removes its copies.

The assignment and its construction have separate rows. Each carries a digest over the campaign, roster unit, reference, source, custom version and serialized construction. Losing one row or changing its content makes the read fail. A unit with neither row remains unbound. An old built-in assignment has no evidence of its original catalog contents. A later save cannot supply that evidence. Conversion must report those cases separately.

The strict event formats stay unchanged. Browser recovery reads custom snapshots from the opening event. For a bound built-in, the local match metadata holds the session unit ID, roster identity and assignment digest. Recovery checks the stored copy against that digest before adapting the unit. It requires the campaign server. An event stream alone cannot prove the original built-in construction.

## Older campaigns and recordings

An unchanged historical roster entry with no assignment remains unbound. A later save preserves the original record. A named library version can still be read from its exact row. If neither an assigned copy nor a library version exists for a custom unit, report the affected instance and withhold new launch and repair calculations. The player can explicitly select a verified revision. New custom references require a saved version even on a direct campaign write.

An older built-in reference can still use the live catalog for compatibility. Treat that resolution as unverified during conversion. A missing entry stays unresolved. Pre-existing recordings without assignment metadata retain their original recovery behavior. For new co-op matches, store the roster identity and digest for each bound built-in in match metadata. Reject a mismatched copy before moving the stored history on restart or live rewind.

Recheck persisted repair limits against the assigned construction, including values next to a copied digest. Apply these checks as part of loading the server record. They must leave damage, the campaign head and the unsaved-edit marker alone.

## Verification

Start with the [Locust and Commando comparison](../../../docs/audits/2026-12-12-mekstation-direction.md#reproductions-at-d5b4184e8). Repeat after an edit and a second save. Check two roster entries across reload and swapped deployment order. Use temporary records only.

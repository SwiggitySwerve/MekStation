## 1. Compare a saved design

- [x] 1.1 Record `sourceDefinition` on BattleMech, vehicle, aerospace, Battle Armor, infantry and ProtoMech library saves, keep it through drafts and copies, and never record a unit as its own original.
- [x] 1.2 Parse and build `/compare` links for lineage, stock and saved-version bases, and resolve the recorded original by exact id and family.
- [x] 1.3 Project both sides through the editor save path and diff stats, armor and mounts, with the compatibility warnings.
- [x] 1.4 Load designs and bases with distinct failure states, and show the picker, notices and diff.
- [x] 1.5 Link the saved and stock detail pages to the comparison.

## 2. Report battle eligibility

- [x] 2.1 Add the eligibility schema, service, route and same-host route census entry using the existing combat reader and Solo enrollment check.
- [x] 2.2 Show eligibility on the saved design page with stale, retry and late-answer handling.
- [x] 2.3 Prove a saved custom Manticore through restart, adaptation and one full engine turn, and its Solo refusal beside the stock Manticore.
- [x] 2.4 Verify a saved custom Stuka through restart, ground-map movement and firing, replay and Solo refusal.

## 3. Guide the other editors

- [x] 3.1 Map aerospace, Battle Armor, infantry and ProtoMech rule results to their correcting controls and show them in the shared Build Status.

## 4. Move designs in and out

- [x] 4.1 Write saved designs as MTF or BLK, read them back through the library importer, and report caveats and refusals.
- [x] 4.2 Offer the download on the saved design page with review, cancel and stale-page handling.
- [x] 4.3 Return saved construction diagnostics on import, admit JSON only when it reopens, and show both in the import dialog.

## 5. Verification

- [x] 5.1 Run the relevant suites together on the final tree and record the result.
- [x] 5.2 Run typecheck, lint, format and `npm run qc:agent-invariants` on the final tree.
- [x] 5.3 Exercise the journey in a browser. Save, compare, check eligibility, follow a family correction, download and re-import, at desktop and phone widths.
- [x] 5.4 Record the checks, mutations and limits in the [dated audit](../../../docs/audits/2026-12-20-guided-battle-designer.md).
- [x] 5.5 Validate this change with OpenSpec in strict mode.

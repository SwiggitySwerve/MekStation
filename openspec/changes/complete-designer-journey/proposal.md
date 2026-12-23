## Why

Players need to see what changed in a saved design, fix construction issues, check battle and campaign eligibility, and share a file they can reopen.

## What Changes

- Compare a saved design, at its current or a named saved version, with the original its editor recorded in `sourceDefinition`, with a chosen stock unit or with another saved design at an exact version. The comparison never guesses a base from names.
- Report, for one saved design, whether the server's combat reader accepts it and whether Solo enrollment would accept it, with a reason and next step for each refusal. The report reuses the existing owners and adds no permission.
- List the existing aerospace, Battle Armor, infantry and ProtoMech rule results in the shared Build Status panel, each with the control that corrects it.
- Download a saved design as MTF or BLK only after MekStation's own importer reads the file back, and list what the file does not carry.
- Report construction diagnostics saved with a BLK import apart from parser notes, and refuse JSON imports that would not reopen.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-comparison` covers saved-design comparison and its links from unit pages.
- `custom-unit-combat` covers per-design combat and Solo eligibility report.
- `unit-info-banner` covers Build Status guidance for the aerospace, Battle Armor, infantry and ProtoMech editors.
- `unit-services` covers design downloads with read-back, import construction diagnostics and JSON reopen admission.

## Non-goals

No new construction, combat, enrollment or validation rule. No new combat family, no Solo enrollment of non-BattleMech saved designs, no authentication or authorization change, no capital-ship editing or export, and no claim that a downloaded or imported file is equivalent in MegaMek, MegaMekLab or any other program. Saved design formats, replay data, campaign state and generated schemas stay unchanged apart from the optional `sourceDefinition` field the editors already write.

## Impact

Touches the `/compare` page and its modules, the saved and stock unit detail pages, a new `GET /api/units/custom/:id/eligibility` route, the four family editors' status areas, the import route and dialog, the MTF writer and new download services. All editable families retain recorded origins. Capital ships remain read-only.

Baseline: [unit comparison](../../specs/unit-comparison/spec.md), [custom unit combat](../../specs/custom-unit-combat/spec.md), [unit info banner](../../specs/unit-info-banner/spec.md), [unit services](../../specs/unit-services/spec.md) and [import rules](../../../src/services/units/IMPORT_RULES.md).

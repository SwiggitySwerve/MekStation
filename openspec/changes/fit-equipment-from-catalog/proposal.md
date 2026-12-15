# Keep catalog context and placement choices consistent

## Why

A search follows the player to a different unit, and editing a weapon or returning from another tab can send the player back to the first page. Quick assignment can also suggest moving a fixed OmniMech item that the editor will refuse to move.

## What Changes

Keep each open editor's own search, filters, sort, page, expanded row and scroll position. Refresh the results after edits without losing a valid page. Use the existing single-location placement rules for catalog and loadout choices, including fixed mounts.

## Impact

The equipment browser and BattleMech placement callers change. Existing controls, unit formats, history, split allocation and the shared catalog stay in place. Browsing preferences expire with the editor.

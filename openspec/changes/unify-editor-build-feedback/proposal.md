# Use one result for the current edit

## Why

Adding two ER PPCs to an Atlas AS7-D produced three different accounts of the same build. The header showed three errors and one warning, Preview listed only three errors, and a notification still reported the previous seven-ton excess. The current excess was fourteen tons.

## What Changes

- Share the current BattleMech build across the workbench, Overview, Armor and Equipment.
- Open the existing Build Status panel from Preview, with the same explanation, corrective actions and focus handling.
- Retire a validation notification when it no longer describes the current edit. Leave unrelated notifications alone.

## Impact

This affects editor feedback and the layout of notifications with actions. The validation rules, saved designs, campaign state, printed page and PDF stay unchanged.

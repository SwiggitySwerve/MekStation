## Why

The original checks matched Battle Value and overall validity on 9,815 stock designs. They could compare complete mass on only 5,793 of them. A passing stock design also tells us little about a bad edit or an AI using a different movement cost or attack number.

## What Changes

- Complete the [construction calculations](../../specs/construction-rules-core/spec.md) and measure individual inputs where the source supports them. Keep unknown inputs visible.
- Preserve [Battle Value](../../specs/battle-value-system/spec.md) for individual mounts across load, save and reopen. Check mixed-tech facing markers and aliases even when a unit total agrees.
- Check the [validation framework](../../specs/unit-validation-framework/spec.md) on both sides of each rule boundary, including edits to stock designs.
- Use the same [movement rules](../../specs/movement-system/spec.md) and [ranged attack inputs](../../specs/to-hit-resolution/spec.md) for human and automated play.

## Impact

This continues [Phase 2](../../planning/ACTIVE-CHANGES-ROADMAP.md). It changes calculation owners, their consumers, tests and comparison tools. The [verification record](../../../docs/audits/2026-12-12-mekstation-direction.md#integrated-phase-2-verification) distinguishes approved, source-backed catalog corrections and new-run expectations from historical recordings. Historical recordings, the pinned reference and the original November approval remain intact. Campaign configuration belongs to Phase 3.

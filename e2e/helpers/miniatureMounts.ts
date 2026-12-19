/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import type { Locator } from '@playwright/test';

// The smooth image paints the exterior. Its inspection paths retain a
// selectable identity for each mount, including faces on the far side.
export function itemIds(
  svg: Locator,
  attributes: string,
): Promise<(string | null)[]> {
  return svg
    .locator('path[data-instance-id]' + attributes)
    .evaluateAll((paths) =>
      [
        ...new Set(paths.map((path) => path.getAttribute('data-instance-id'))),
      ].sort(),
    );
}

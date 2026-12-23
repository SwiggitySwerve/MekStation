/**
 * The Orion forearm of the plain carrier has one barrel point and no room for
 * a rack, so each stock arm launcher is missing there and nothing else is.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryPrint } from '../gallery/selection';

/** The expected stock issues, one row per stock variant. */
export const missingArmRacks = (stock: IGalleryPrint['stock']): string[][] =>
  stock.map(({ status }) =>
    status.weapons
      .filter(
        (w) =>
          (w.location === L.LEFT_ARM || w.location === L.RIGHT_ARM) &&
          isLauncherStyle(w.style),
      )
      .map((w) => 'missing:' + w.instanceId),
  );

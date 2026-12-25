/** Which units stand guard over prisoners: those of the security forces. */
import type { IForce } from '@/types/campaign/Force';

import { ForceRole } from '@/types/campaign/enums/ForceRole';

/** Takes the forces of a campaign or of its saved body. */
export const guardUnitIds = (
  forces:
    | Iterable<readonly [string, Pick<IForce, 'forceType' | 'unitIds'>]>
    | undefined,
): ReadonlySet<string> =>
  new Set(
    Array.from(forces ?? []).flatMap(([, { forceType, unitIds }]) =>
      forceType === ForceRole.SECURITY ? unitIds : [],
    ),
  );

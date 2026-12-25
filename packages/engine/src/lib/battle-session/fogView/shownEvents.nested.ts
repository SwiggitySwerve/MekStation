/** Rows for records that travel inside several kinds of event. */
import type { IFallOnUnit } from '@/types/gameplay';

import { partyRule, type Field } from './shownEvents.rule';

/** A unit dropped onto another: two parties, like any attack. */
export const FALL_ON_UNIT = partyRule({ faller: 'unitId', below: 'targetId' }, {
  unitId: { faller: 'contact' },
  targetId: { below: 'contact' },
  toHitNumber: { faller: 'identified', below: 'contact' },
  roll: 'open',
  hit: 'open',
  damage: { below: 'contact' },
} satisfies Record<keyof IFallOnUnit, Field>);

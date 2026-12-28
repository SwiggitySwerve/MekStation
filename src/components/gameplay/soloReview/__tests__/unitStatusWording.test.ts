/**
 * One status ladder for a unit's recorded end state, worded the
 * way the victory screen's unit table already shows it.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { unitStatusLabel } from '../soloReviewModel';
import {
  UNIT_STATUS_LABEL,
  unitStatusKind,
  type UnitStatusKind,
} from '../unitStatusWording';

type Flags = Pick<
  IUnitGameState,
  'destroyed' | 'hasEjected' | 'hasRetreated' | 'capturedBy' | 'shutdown'
>;
const unit = (flags: Partial<Flags>): IUnitGameState =>
  ({
    destroyed: false,
    hasEjected: false,
    hasRetreated: false,
    shutdown: false,
    ...flags,
  }) as IUnitGameState;

/** The victory screen's ladder, written out independently. */
const VICTORY_CASES: readonly [Partial<Flags>, UnitStatusKind, string][] = [
  [{}, 'operational', 'Operational'],
  [{ shutdown: true }, 'shutdown', 'Shutdown'],
  [{ hasRetreated: true }, 'retreated', 'Retreated'],
  [{ hasRetreated: true, capturedBy: 'host' }, 'captured', 'Captured'],
  [{ hasEjected: true }, 'ejected', 'Ejected'],
  [
    { hasEjected: true, hasRetreated: true, shutdown: true },
    'ejected',
    'Ejected',
  ],
  [{ hasRetreated: true, shutdown: true }, 'retreated', 'Retreated'],
  [{ destroyed: true }, 'destroyed', 'Destroyed'],
  [
    { destroyed: true, hasEjected: true, shutdown: true },
    'destroyed',
    'Destroyed',
  ],
];

describe('unit status wording', () => {
  it.each(VICTORY_CASES)('%j reads as %s', (flags, kind, label) => {
    const state = unit(flags);
    expect(unitStatusKind(state)).toBe(kind);
    expect(UNIT_STATUS_LABEL[kind]).toBe(label);
    expect(unitStatusLabel(state)).toBe(label);
  });

  it('says a unit with no recorded state was not recorded', () => {
    expect(unitStatusLabel(undefined)).toBe('Not Recorded');
  });
});

/**
 * One status ladder for a unit's recorded end state, worded and toned the
 * way the victory screen's unit table already shows it.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { IUnitGameState } from '@/types/gameplay';

import { unitStatusLabel } from '../soloReviewModel';
import {
  UNIT_STATUS_LABEL,
  UNIT_STATUS_TONE,
  unitStatusKind,
  type UnitStatusKind,
} from '../unitStatusWording';

type Flags = Pick<
  IUnitGameState,
  'destroyed' | 'hasEjected' | 'hasRetreated' | 'shutdown'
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
const VICTORY_CASES: readonly [
  Partial<Flags>,
  UnitStatusKind,
  string,
  string,
][] = [
  [{}, 'operational', 'Operational', 'text-emerald-400'],
  [{ shutdown: true }, 'shutdown', 'Shutdown', 'text-amber-400'],
  [{ hasRetreated: true }, 'retreated', 'Retreated', 'text-amber-400'],
  [{ hasEjected: true }, 'ejected', 'Ejected', 'text-amber-400'],
  [
    { hasEjected: true, hasRetreated: true, shutdown: true },
    'ejected',
    'Ejected',
    'text-amber-400',
  ],
  [
    { hasRetreated: true, shutdown: true },
    'retreated',
    'Retreated',
    'text-amber-400',
  ],
  [{ destroyed: true }, 'destroyed', 'Destroyed', 'text-red-400'],
  [
    { destroyed: true, hasEjected: true, shutdown: true },
    'destroyed',
    'Destroyed',
    'text-red-400',
  ],
];

describe('unit status wording', () => {
  it.each(VICTORY_CASES)('%j reads as %s', (flags, kind, label, tone) => {
    const state = unit(flags);
    expect(unitStatusKind(state)).toBe(kind);
    expect(UNIT_STATUS_LABEL[kind]).toBe(label);
    expect(UNIT_STATUS_TONE[kind]).toBe(tone);
    expect(unitStatusLabel(state)).toBe(label);
  });

  it('says a unit with no recorded state was not recorded', () => {
    expect(unitStatusLabel(undefined)).toBe('Not recorded');
  });
});

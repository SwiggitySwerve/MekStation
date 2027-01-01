/**
 * The words of the sandbox's automatic resets, as their form and the setup
 * page say them.
 */
import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { listed } from '@/utils/formatting/listed';

/** What can be put back each round, and its name. */
export const PUT_BACK = [
  ['damage', 'Damage'],
  ['heat', 'Heat'],
  ['ammo', 'Ammo'],
] as const;

/** The headings of the form, and what restored damage does not undo. */
export const RESET_WORDS = {
  title: 'Automatic Resets',
  eachRound: 'Restore Both Sides at the Start of Each Round',
  damageStays: 'Lost torsos and some critical hits stay.',
  whenLost: 'When Any Unit Is Destroyed or Ejects',
} as const;

/**
 * What can happen when a unit is lost: its name, what the form says under it
 * and its part of the line.
 */
export const WHEN_LOST: readonly {
  readonly value: ISandboxResets['unitLost'];
  readonly label: string;
  readonly then?: string;
  readonly says?: string;
  /** That part for a phone. */
  readonly short?: string;
}[] = [
  { value: 'nothing', label: 'Nothing' },
  {
    value: 'respawn',
    label: 'Respawn',
    then: 'It comes back where it started, next round.',
    says: 'Respawn on Unit Loss',
    short: 'Respawn',
  },
  {
    value: 'restart',
    label: 'Start Again',
    then: 'Starts again when any unit is lost. Same map and units, new dice.',
    says: 'Restart on Unit Loss',
    short: 'Restart',
  },
];

/** The resets that are on in a few words, or that there is none. */
export function resetsLine(resets: ISandboxResets | undefined): string {
  const names = PUT_BACK.filter(([key]) => resets?.eachTurn[key]).map(
    ([, name]) => name,
  );
  const parts = [
    names.length ? `${listed(names)} Each Round` : undefined,
    WHEN_LOST.find(({ value }) => value === resets?.unitLost)?.says,
  ].filter(Boolean);
  return parts.join(', ') || 'No Resets';
}

/** The same for a phone's bar: the names alone, and what a loss brings. */
export function resetsShort(resets: ISandboxResets | undefined): string {
  const parts = [
    ...PUT_BACK.filter(([key]) => resets?.eachTurn[key]).map(
      ([, name]) => name,
    ),
    ...WHEN_LOST.filter(({ value }) => value === resets?.unitLost).flatMap(
      ({ short }) => short ?? [],
    ),
  ];
  return parts.join(', ') || 'No Resets';
}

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

/** What can happen when a unit is lost, its name, and its part of the line. */
export const WHEN_LOST: readonly {
  readonly value: ISandboxResets['unitLost'];
  readonly label: string;
  readonly says?: string;
}[] = [
  { value: 'nothing', label: 'Nothing' },
  { value: 'respawn', label: 'Respawn', says: 'Lost units respawn.' },
  {
    value: 'restart',
    label: 'Start Again',
    says: 'Starts again after a loss.',
  },
];

/** The resets that are on in one short line; nothing while none is. */
export function resetsLine(
  resets: ISandboxResets | undefined,
): string | undefined {
  if (!resets) return undefined;
  const names = PUT_BACK.filter(([key]) => resets.eachTurn[key]).map(
    ([, name], at) => (at ? name.toLowerCase() : name),
  );
  const parts = [
    names.length ? `${listed(names)} restored each round.` : undefined,
    WHEN_LOST.find(({ value }) => value === resets.unitLost)?.says,
  ].filter(Boolean);
  return parts.join(' ') || undefined;
}

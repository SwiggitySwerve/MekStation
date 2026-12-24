/** The fire modes the computer may pick for a weapon in a player's battle. */
import type { IUnitGameState } from '@/types/gameplay';

import { autocannonFiringModes } from '@/utils/gameplay/autocannonModes';
import { mmlFiringModes } from '@/utils/gameplay/mmlRounds';
import {
  riscPulseShotHeat,
  workingRiscPulseModule,
} from '@/utils/gameplay/riscPulseModule';

import type { IWeapon } from './types';

/** A laser with a working RISC laser pulse module may pulse; an MML has two loads. */
export function withFireModes(weapon: IWeapon, unit: IUnitGameState): IWeapon {
  const firingModes = workingRiscPulseModule(unit, weapon.id)
    ? {
        kind: 'pulse' as const,
        defaultModeId: 'Direct',
        modes: (['Direct', 'Pulse'] as const).map((id) => ({
          id,
          damage: weapon.damage,
          heat: riscPulseShotHeat(weapon.heat, id),
          shotsPerTurn: 0,
        })),
      }
    : // A hydrated weapon lists its modes already.
      weapon.firingModes
      ? undefined
      : (autocannonFiringModes(weapon) ?? mmlFiringModes(weapon));
  return firingModes ? { ...weapon, firingModes } : weapon;
}

/** The fire modes the computer may pick for a weapon in a player's battle. */
import type { IUnitGameState } from '@/types/gameplay';

import { autocannonFiringModes } from '@/utils/gameplay/autocannonModes';
import {
  riscPulseShotHeat,
  workingRiscPulseModule,
} from '@/utils/gameplay/riscPulseModule';

import type { IWeapon } from './types';

/** A laser with a working RISC laser pulse module may pulse. */
export function withPulseMode(weapon: IWeapon, unit: IUnitGameState): IWeapon {
  if (!workingRiscPulseModule(unit, weapon.id)) return weapon;
  const modes = (['Direct', 'Pulse'] as const).map((id) => ({
    id,
    damage: weapon.damage,
    heat: riscPulseShotHeat(weapon.heat, id),
    shotsPerTurn: 0,
  }));
  return {
    ...weapon,
    firingModes: { kind: 'pulse', defaultModeId: 'Direct', modes },
  };
}

/** The weapon with the modes it offers in this unit's hands. */
export function withFireModes(weapon: IWeapon, unit: IUnitGameState): IWeapon {
  const pulsed = withPulseMode(weapon, unit);
  if (pulsed !== weapon) return pulsed;
  const firingModes = autocannonFiringModes(weapon);
  return firingModes ? { ...weapon, firingModes } : weapon;
}

import type { IToHitModifierDetail } from '@/types/gameplay';

import {
  isPopUpMineLauncher,
  POP_UP_MINE_TO_HIT,
} from '../battlearmor/popUpMines';

/** What a shot starts from: gunnery, or the number a pop-up mine has instead. */
export function shotBaseModifier(
  gunnery: number,
  weapon: { readonly id?: string; readonly name?: string },
): IToHitModifierDetail {
  return isPopUpMineLauncher(weapon.id, weapon.name)
    ? {
        name: 'Pop-up Mine',
        value: POP_UP_MINE_TO_HIT,
        source: 'base',
        description: 'Pop-up mines have a number of their own, not gunnery',
      }
    : createBaseModifier(gunnery);
}

export function createBaseModifier(gunnery: number): IToHitModifierDetail {
  return {
    name: 'Gunnery Skill',
    value: gunnery,
    source: 'base',
    description: `Pilot gunnery skill: ${gunnery}`,
  };
}

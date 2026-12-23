/** A side built without armor is not a side that lost its armor. */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  GameSide,
  type IGameUnit,
  type IUnitGameState,
} from '@/types/gameplay';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';

import { forcedWithdrawalReasonFor } from '../forcedWithdrawal';

/** Its turret has no armor. */
const flamer = require('../../../../../../../public/data/units/vehicles/Engineering Vehicle (Flamer).json');
/** No armor at all. */
const trike = require('../../../../../../../public/data/units/vehicles/Death Trike.json');

function deployed(
  data: IFullUnit,
  condition?: (unit: IGameUnit) => IGameUnit['campaignCondition'],
): IUnitGameState {
  const { unitType, vehicleInit } = adaptUnitFromData(data);
  const unit: IGameUnit = {
    id: 'vehicle',
    name: 'Vehicle',
    side: GameSide.Player,
    unitRef: data.id,
    pilotRef: 'crew',
    gunnery: 4,
    piloting: 5,
    unitType: unitType as IGameUnit['unitType'],
    vehicleInit,
  };
  return createInitialUnitState(
    unit,
    { q: 0, r: 0 },
    undefined,
    undefined,
    condition?.(unit),
  );
}

/** The unit with the armor of one side gone. */
function stripped(unit: IUnitGameState, side: string): IUnitGameState {
  if (unit.combatState?.kind !== 'vehicle') throw new Error('not a vehicle');
  const { state } = unit.combatState;
  return {
    ...unit,
    combatState: {
      kind: 'vehicle',
      state: { ...state, armor: { ...state.armor, [side]: 0 } },
    },
  };
}

it.each([
  ['Engineering Vehicle (Flamer)', flamer],
  ['Death Trike', trike],
])('an undamaged %s does not withdraw', (_name, data) => {
  expect(forcedWithdrawalReasonFor(deployed(data), undefined)).toBeNull();
});

it('withdraws once a side that had armor is stripped', () => {
  expect(
    forcedWithdrawalReasonFor(stripped(deployed(flamer), 'Front'), undefined),
  ).toBe('crippled');
});

it('counts armor the unit lost in an earlier battle as lost', () => {
  const unit = deployed(flamer, ({ vehicleInit }) => ({
    armor: { ...vehicleInit?.armor, Front: 0 } as Record<string, number>,
    structure: { ...vehicleInit?.structure } as Record<string, number>,
    ammo: {},
    heat: 0,
    pilotWounds: 0,
  }));
  expect(forcedWithdrawalReasonFor(unit, undefined)).toBe('crippled');
});

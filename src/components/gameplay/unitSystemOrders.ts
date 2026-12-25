import type {
  IGameSession,
  IWeaponJamOrder,
  MovementEnhancementActivationKind,
  UnitOrder,
} from '@/types/gameplay';

import { mayOrderMovementEnhancement } from '@/utils/gameplay/movement/movementBoosterState';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';

/** What the player reads on the orders for a unit's own systems. */
export const CLEAR_TURRET_JAM_ORDER = {
  label: 'Clear Turret Jam',
  detail: 'This unit fires no weapons this turn.',
} as const;

export const clearWeaponJamOrder = (
  name: string,
): { readonly label: string; readonly detail: string } => ({
  label: `Clear ${name} Jam`,
  detail: 'This unit fires no weapons this turn.',
});

/** The jammed guns the unit may be told to clear now. */
export function weaponJamOrdersFor(
  session: IGameSession | null,
  unitId: string | null,
): readonly IWeaponJamOrder[] {
  if (!session || !unitId) return [];
  const byLocation = session.units.find(({ id }) => id === unitId)?.vehicleInit
    ?.criticalAvailability?.weaponsByLocation;
  return Object.values(byLocation ?? {})
    .flatMap((guns) => guns ?? [])
    .filter(({ id }) => mayOrderWeaponJamCleared(session, unitId, id))
    .map(({ id, name }) => ({ weaponId: id, name }));
}

export const UNIT_ORDER_TEXT: Readonly<
  Record<UnitOrder, { readonly label: string; readonly detail: string }>
> = {
  ecm: { label: 'Switch to ECM', detail: 'Takes effect next turn.' },
  eccm: { label: 'Switch to ECCM', detail: 'Takes effect next turn.' },
  'ecm-eccm': {
    label: 'Switch to ECM & ECCM',
    detail: 'Takes effect next turn.',
  },
  'ecm-off': { label: 'Switch ECM Off', detail: 'Takes effect next turn.' },
  'ghost-targets': {
    label: 'Switch ECM to Ghost Targets',
    detail:
      'From next turn it makes a ghost target each turn, but no ECM field.',
  },
  'ecm-ghost': {
    label: 'Switch to ECM & Ghost Targets',
    detail:
      'From next turn it makes a ghost target each turn, and its field is that of a standard ECM suite.',
  },
  'eccm-ghost': {
    label: 'Switch to ECCM & Ghost Targets',
    detail:
      'From next turn it makes a ghost target each turn, and works as a standard suite on ECCM.',
  },
  'target-long': {
    label: 'Target Long Range',
    detail: 'Next turn: -1 to hit at long range, +1 at short range.',
  },
  'target-short': {
    label: 'Target Short Range',
    detail: 'Next turn: -1 to hit at short range, +1 at long range.',
  },
  'shut-down': {
    label: 'Shut Down',
    detail:
      'This is its movement. It cannot move or fire until you start it up in a later turn.',
  },
  'start-up': {
    label: 'Start Up',
    detail: 'This is its movement. It can fire again this turn.',
  },
  dodge: {
    label: 'Dodge',
    detail:
      '+2 to physical attacks against it this turn. It makes no physical attack.',
  },
  'clear-jam': {
    label: 'Clear Jam',
    detail:
      'It may then walk or stand still, but not run or jump. It makes no attacks this turn and rolls to free each jammed Rotary autocannon.',
  },
  detonate: {
    label: 'Detonate Implants',
    detail:
      "Every trooper goes before this turn's fire and the unit is destroyed. A platoon also damages every unit in its hex, friend or foe.",
  },
  'detonate-half': {
    label: 'Detonate Half',
    detail:
      "Half the troopers go before this turn's fire; the rest stay in the battle but make no attack. A platoon also damages every unit in its hex, friend or foe.",
  },
  'lay-charges': {
    label: 'Lay Charges',
    detail:
      'From next turn, each turn of work in this building adds damage, for up to six turns. It cannot move or attack meanwhile.',
  },
  'set-charges': {
    label: 'Set Charges',
    detail:
      'Ends the work. Your side can explode the charges in any later turn.',
  },
  'detonate-charges': {
    label: 'Explode Charges',
    detail:
      'All charges your side has set explode at the end of this turn. This unit can still attack.',
  },
};

export const stealthArmorOrder = (order: 'on' | 'off') => ({
  label: order === 'on' ? 'Stealth Armor On' : 'Stealth Armor Off',
  detail: 'Takes effect next turn.',
});

/** Which way the unit may be told to switch its stealth armor now, if any. */
export function stealthArmorOrderFor(
  session: IGameSession | null,
  unitId: string | null,
): 'on' | 'off' | undefined {
  if (!session || !unitId || !mayOrderStealthArmorSwitch(session, unitId))
    return undefined;
  return orderedStealthArmorOn(session.currentState.units[unitId])
    ? 'off'
    : 'on';
}

/** The boosters the unit may be told to arm now. */
export function boosterOrdersFor(
  session: IGameSession,
  unitId: string | null,
): readonly MovementEnhancementActivationKind[] {
  return (['MASC', 'Supercharger'] as const).filter((enhancement) =>
    mayOrderMovementEnhancement(session, unitId, enhancement),
  );
}

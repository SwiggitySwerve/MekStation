import type {
  IChargeOrder,
  ICommandAmount,
  IGameSession,
  IWeaponJamOrder,
  MovementEnhancementActivationKind,
  OfferedUnitOrder,
} from '@/types/gameplay';

import { chargesToSetOff } from '@/utils/gameplay/demolitionOrders';
import { mayOrderMovementEnhancement } from '@/utils/gameplay/movement/movementBoosterState';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import {
  detonationForecast,
  implantDamage,
  type IDetonation,
} from '@/utils/gameplay/suicideImplants';
import { mayGiveUnitOrder } from '@/utils/gameplay/unitOrders';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';

/** What the player reads on the orders for a unit's own systems. */
export const CLEAR_TURRET_JAM_ORDER = {
  label: 'Clear Turret Jam',
  detail: 'This unit fires no weapons this round.',
} as const;

export const clearWeaponJamOrder = (
  name: string,
): { readonly label: string; readonly detail: string } => ({
  label: `Clear ${name} Jam`,
  detail: 'This unit fires no weapons this round.',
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

const UNIT_ORDER_TEXT: Readonly<
  Record<OfferedUnitOrder, { readonly label: string; readonly detail: string }>
> = {
  ecm: { label: 'Switch to ECM', detail: 'Takes effect next round.' },
  eccm: { label: 'Switch to ECCM', detail: 'Takes effect next round.' },
  'ecm-eccm': {
    label: 'Switch to ECM & ECCM',
    detail: 'Takes effect next round.',
  },
  'ecm-off': { label: 'Switch ECM Off', detail: 'Takes effect next round.' },
  'ghost-targets': {
    label: 'Switch ECM to Ghost Targets',
    detail:
      'From next round it makes a ghost target each round, but no ECM field.',
  },
  'ecm-ghost': {
    label: 'Switch to ECM & Ghost Targets',
    detail:
      'From next round it makes a ghost target each round, and its field is that of a standard ECM suite.',
  },
  'eccm-ghost': {
    label: 'Switch to ECCM & Ghost Targets',
    detail:
      'From next round it makes a ghost target each round, and works as a standard suite on ECCM.',
  },
  'target-long': {
    label: 'Target Long Range',
    detail: 'Next round: -1 to hit at long range, +1 at short range.',
  },
  'target-short': {
    label: 'Target Short Range',
    detail: 'Next round: -1 to hit at short range, +1 at long range.',
  },
  'shut-down': {
    label: 'Shut Down',
    detail:
      'This is its movement. It cannot move or fire until you start it up in a later round.',
  },
  'start-up': {
    label: 'Start Up',
    detail: 'This is its movement. It can fire again this round.',
  },
  dodge: {
    label: 'Dodge',
    detail:
      '+2 to physical attacks against it this round. It makes no physical attack.',
  },
  'clear-jam': {
    label: 'Clear Jam',
    detail:
      'It may then walk or stand still, but not run or jump. It makes no attacks this round and rolls to free each jammed Rotary autocannon.',
  },
  detonate: {
    label: 'Detonate Implants',
    detail: "They go off before this round's fire, and it cannot be undone.",
  },
  'lay-charges': {
    label: 'Lay Charges',
    detail:
      'From next round, each round of work in this hex adds damage, for up to six rounds. It cannot move or attack meanwhile.',
  },
  'set-charges': {
    label: 'Set Charges',
    detail:
      'Ends the work. Your side can explode the charges in any later round.',
  },
  'detonate-charges': {
    label: 'Explode All Charges',
    detail:
      'All charges your side has set explode at the end of this round. This unit can still attack.',
  },
  'lay-mines': {
    label: 'Lay Mines Here',
    detail:
      'Lays mines of strength 10 in this hex and spends one load. It can still move, but not fire this round.',
  },
  'lay-mines-after-move': {
    label: 'Lay Mines After Move',
    detail:
      'Lays mines of strength 10 where its move ends, unless it falls. Battle armor must jump or fly there. It cannot fire this round. Order it again to take it back.',
  },
};

/** What the player reads on an order; clearing a jam may leave its attacks. */
export function unitOrderText(
  order: OfferedUnitOrder,
  attacksWhileClearing: true | undefined,
): { readonly label: string; readonly detail: string } {
  const text = UNIT_ORDER_TEXT[order];
  return order === 'clear-jam' && attacksWhileClearing
    ? {
        ...text,
        detail:
          'It may then walk or stand still, but not run or jump. It can still attack, and it rolls to free each jammed Rotary autocannon.',
      }
    : text;
}

/** What a crew's own implants do to its unit. */
const CREW_DETONATION: Readonly<Record<'mek' | 'vehicle' | 'aero', string>> = {
  mek: "The pilot dies and the 'Mech is out of the battle. Its head takes 1 damage to the structure and two rolls for critical hits.",
  vehicle:
    'The crew is killed and the vehicle is out of the battle. Every side takes 1 damage to the structure and two rolls for critical hits.',
  aero: 'The pilot dies and the aircraft is out of the battle. Its nose takes 1 damage.',
};

function detonationText(
  { structure, kind, troopers }: IDetonation,
  others: readonly string[],
  dying: number,
): string {
  if (kind === 'mek' || kind === 'vehicle' || kind === 'aero')
    return `${CREW_DETONATION[kind]} No other unit is harmed.`;
  const left = troopers - dying;
  const own =
    left === 0
      ? `All ${troopers} troopers die and the unit is destroyed.`
      : `${dying} of ${troopers} troopers ${dying === 1 ? 'dies' : 'die'}. The other ${left} make no attack this round.`;
  const damage = implantDamage(dying);
  const blast =
    others.length > 0 && damage > 0
      ? `${damage} damage to ${others.join(', ')}.`
      : 'No other unit is harmed.';
  const wall =
    structure && dying > 1
      ? ` The ${structure.replace('-', ' ')} loses ${Math.floor(dying / 2)} CF.`
      : '';
  return `${own} ${blast}${wall}`;
}

/** How many may set off their implants now, and what each number does. */
export function detonationAmountFor(
  session: IGameSession | null,
  unitId: string | null,
): ICommandAmount | undefined {
  if (!session || !unitId || !mayGiveUnitOrder(session, unitId, 'detonate'))
    return undefined;
  const forecast = detonationForecast(session, unitId);
  const others = forecast.unitIds.map(
    (id) => session.units.find((unit) => unit.id === id)?.name ?? id,
  );
  return {
    label: 'Troopers',
    max: forecast.troopers,
    detail: (dying: number): string => detonationText(forecast, others, dying),
  };
}

/** The question before one charge explodes; its sentence says which. */
export const CHARGE_QUESTION = {
  title: 'Explode This Charge?',
  confirm: 'Explode',
} as const;

const STRUCTURE_NAME = {
  building: 'Building',
  bridge: 'Bridge',
  'fuel-tank': 'Fuel Tank',
};

/**
 * One order for each charge while the side has several; the order for all does
 * for a single one. Equal charges in a hex share an order, which sets off one.
 */
export function chargeOrdersFor(
  session: IGameSession | null,
  unitId: string | null,
): readonly IChargeOrder[] {
  if (
    !session ||
    !unitId ||
    !mayGiveUnitOrder(session, unitId, 'detonate-charges')
  )
    return [];
  const charges = chargesToSetOff(session, session.currentState.units[unitId]);
  if (charges.length < 2) return [];
  const orders = charges.map(({ structure, hex, damage }) => ({
    charge: { hex, damage },
    label: `Explode Charge: ${STRUCTURE_NAME[structure]} ${hex.q},${hex.r}, ${damage} Damage`,
    detail: `The ${STRUCTURE_NAME[structure].toLowerCase()} at ${hex.q},${hex.r} takes ${damage} damage at the end of this round. The other charges stay. This unit can still attack.`,
  }));
  return orders.filter(
    ({ label }, index) =>
      orders.findIndex((order) => order.label === label) === index,
  );
}

export const stealthArmorOrder = (order: 'on' | 'off') => ({
  label: order === 'on' ? 'Stealth Armor On' : 'Stealth Armor Off',
  detail: 'Takes effect next round.',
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

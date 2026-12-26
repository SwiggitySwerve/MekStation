/**
 * What a unit and the battle hold of demolition charges. The orders and the
 * explosions are in `demolitionCharges.ts`. MegaMek 48fcb2f64a1b.
 */
import type {
  IChargeChoice,
  IDemolitionCharge,
  IGameState,
  ITerrainChangedPayload,
  IUnitGameState,
  UnitOrder,
} from '@/types/gameplay';

import { GamePhase, TerrainType } from '@/types/gameplay';

import { hexEquals } from './hexMath';
import { terrainFeaturesFromString } from './terrainEncoding';

/** Further turns add nothing (LayExplosivesAttackAction.java:57). */
export const DEMOLITION_TURNS = 6;

/** Damage a trooper adds each turn: a standard SRM launcher's (:93-100). */
const DAMAGE_PER_TROOPER = 1.14;

/** What a detonation is called in the log, where weapons have their id. */
export const DEMOLITION_CHARGE_ID = 'demolition-charge';

const DEMOLITION_ORDERS = [
  'lay-charges',
  'set-charges',
  'detonate-charges',
] as const satisfies readonly UnitOrder[];

export type DemolitionOrder = (typeof DEMOLITION_ORDERS)[number];

export function isDemolitionOrder(order: UnitOrder): order is DemolitionOrder {
  return (DEMOLITION_ORDERS as readonly UnitOrder[]).includes(order);
}

export function carriesCharges({ combatState }: IUnitGameState): boolean {
  return (
    combatState?.kind === 'platoon' &&
    combatState.state.demolitionCharges === true
  );
}

function damagePerTurn({ combatState }: IUnitGameState): number {
  const troopers =
    combatState?.kind === 'platoon' ? combatState.state.survivingTroopers : 0;
  return Math.round(DAMAGE_PER_TROOPER * troopers);
}

function damageAfter(unit: IUnitGameState, turns: number): number {
  return damagePerTurn(unit) * Math.min(turns, DEMOLITION_TURNS);
}

/** What the charge a unit works on would do if it were set now. */
export function chargeDamage(unit: IUnitGameState): number {
  return damageAfter(unit, unit.layingCharges?.turns ?? 0);
}

/**
 * The charges once the weapon phase is over. One ordered set in it is as large
 * as the troopers left after its fire make it, and there is none without them
 * (TWGameManager.java:16850-16880, 29705-29708).
 */
export function chargesAfterFire(
  { demolitionCharges }: IGameState,
  units: IGameState['units'],
): Pick<IGameState, 'demolitionCharges'> {
  if (!demolitionCharges?.some(({ setBy }) => setBy)) return {};
  return {
    demolitionCharges: demolitionCharges.flatMap(({ setBy, ...charge }) => {
      if (!setBy) return [charge];
      const unit = units[setBy.unitId];
      const damage =
        unit && !unit.destroyed ? damageAfter(unit, setBy.turns) : 0;
      return damage > 0 ? [{ ...charge, damage }] : [];
    }),
  };
}

/**
 * A unit at work on a charge neither moves nor fights (Infantry.java:460).
 * The other side does not know of the work, so it reads what the phase's
 * opening recorded.
 */
export function demolitionSitsOutPhase(
  unit: Pick<IUnitGameState, 'layingCharges' | 'sitsOutPhase'>,
  phase: GamePhase | undefined,
): boolean {
  return (
    (phase === GamePhase.Movement || phase === GamePhase.PhysicalAttack) &&
    (unit.layingCharges !== undefined || unit.sitsOutPhase === phase)
  );
}

export function demolitionBlockedReason(
  unit: Pick<IUnitGameState, 'layingCharges'>,
): string | undefined {
  return unit.layingCharges
    ? 'This unit is laying demolition charges'
    : undefined;
}

/** The charges of the side that no unit has set off yet. */
export function chargesWaiting(
  charges: readonly IDemolitionCharge[],
  side: IDemolitionCharge['side'],
): readonly IDemolitionCharge[] {
  return charges.filter((charge) => charge.side === side && !charge.setOffBy);
}

export const isCharge = (
  charge: IChargeChoice,
  chosen: IChargeChoice,
): boolean =>
  charge.damage === chosen.damage && hexEquals(charge.hex, chosen.hex);

/** The battle after a demolition order, as the order's event records it. */
export function stateAfterDemolitionOrder(
  state: IGameState,
  unitId: string,
  order: DemolitionOrder,
  chosen?: IChargeChoice,
): IGameState {
  const unit = state.units[unitId];
  if (!unit) return state;
  const withWork = (
    layingCharges: IUnitGameState['layingCharges'],
  ): IGameState['units'] => ({
    ...state.units,
    [unitId]: { ...unit, layingCharges },
  });
  const charges = state.demolitionCharges ?? [];
  switch (order) {
    case 'lay-charges':
      return {
        ...state,
        units: withWork({ hex: unit.position, turns: 0 }),
      };
    case 'set-charges':
      return {
        ...state,
        units: withWork(undefined),
        demolitionCharges: [
          ...charges,
          {
            hex: unit.position,
            side: unit.side,
            damage: chargeDamage(unit),
            ...(state.phase === GamePhase.WeaponAttack &&
              unit.layingCharges && {
                setBy: { unitId, turns: unit.layingCharges.turns },
              }),
          },
        ],
      };
    case 'detonate-charges': {
      const waiting = chargesWaiting(charges, unit.side);
      const setOff = chosen
        ? waiting.filter((charge) => isCharge(charge, chosen)).slice(0, 1)
        : waiting;
      return {
        ...state,
        demolitionCharges: charges.map((charge) =>
          setOff.includes(charge) ? { ...charge, setOffBy: unitId } : charge,
        ),
      };
    }
  }
}

/**
 * One more turn of work, or none once the unit is out of the hex
 * (Infantry.java:502-512).
 */
export function advanceDemolition(unit: IUnitGameState): IUnitGameState {
  const work = unit.layingCharges;
  if (!work) return unit;
  return {
    ...unit,
    layingCharges: hexEquals(work.hex, unit.position)
      ? { ...work, turns: work.turns + 1 }
      : undefined,
  };
}

/**
 * The battle once a hex's terrain is replaced: with the structure gone, whoever
 * worked on a charge in it is free again and the charges set there are lost
 * (TWGameManager.java:16451-16468).
 */
export function withoutLostDemolition(
  state: IGameState,
  { hex, terrain }: Pick<ITerrainChangedPayload, 'hex' | 'terrain'>,
): IGameState {
  const here = (at: IDemolitionCharge['hex'] | undefined) =>
    at !== undefined && hexEquals(at, hex);
  const workers = Object.values(state.units).filter((unit) =>
    here(unit.layingCharges?.hex),
  );
  const lost = (state.demolitionCharges ?? []).some((charge) =>
    here(charge.hex),
  );
  if (
    (workers.length === 0 && !lost) ||
    terrainFeaturesFromString(terrain).some(
      ({ type }) =>
        type === TerrainType.Building || type === TerrainType.Bridge,
    )
  ) {
    return state;
  }
  return {
    ...state,
    units: {
      ...state.units,
      ...Object.fromEntries(
        workers.map((unit) => [unit.id, { ...unit, layingCharges: undefined }]),
      ),
    },
    ...(lost && {
      demolitionCharges: state.demolitionCharges?.filter(
        (charge) => !here(charge.hex),
      ),
    }),
  };
}

/** The charges still in place after a detonation in `hex` is recorded. */
export function chargesAfterBlast(
  state: IGameState,
  weaponId: string,
  hex: IDemolitionCharge['hex'],
): IGameState {
  if (weaponId !== DEMOLITION_CHARGE_ID) return state;
  const charges = state.demolitionCharges ?? [];
  const spent = charges.findIndex(
    (charge) => charge.setOffBy && hexEquals(charge.hex, hex),
  );
  return {
    ...state,
    demolitionCharges: charges.filter((_, index) => index !== spent),
  };
}

/** How the work stands, for the unit's details. */
export function demolitionStatus(unit: IUnitGameState): string | undefined {
  const work = unit.layingCharges;
  return (
    work &&
    `Laying Charges: turn ${Math.min(work.turns, DEMOLITION_TURNS)} of ${DEMOLITION_TURNS}, ${chargeDamage(unit)} damage so far`
  );
}

/**
 * Which of its switched gear the computer changes this turn. It weighs only its
 * own unit and the enemies its side can see, draws no dice, and proposes: the
 * orders themselves still decide what is allowed.
 */
import type { IGameState, IUnitGameState } from '@/types/gameplay';

import { HEAT_THRESHOLDS, STEALTH_ARMOR_HEAT } from '@/constants/heat';
import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking';
import { selectedAmmoWeaponType } from '@/utils/gameplay/ammoTracking/weapons';
import {
  ecmSuiteMode,
  hasSwitchableStealthArmor,
  intactECMSuites,
  isStealthArmorSwitchedOn,
} from '@/utils/gameplay/electronicWarfare';
import {
  CAPACITOR_HEAT,
  holdsCharge,
  isPpcWeapon,
  ppcCapacitorMounts,
} from '@/utils/gameplay/gameState/switchedEquipmentState';
import {
  missileHitModifier,
  missileShotContext,
} from '@/utils/gameplay/missileGuidance';
import { orderedStealthArmorOn } from '@/utils/gameplay/stealthArmorSwitch';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IAttackEvent } from './AIPlayerEvents';
import type { IAIUnitState, IWeapon } from './types';

import { computeMovementHeat } from './BotPlayerRetreatSignals';

export type GearOrder =
  | {
      readonly kind: 'SwitchEquipment';
      readonly on: boolean;
      readonly weaponId?: string;
    }
  | { readonly kind: 'SwitchStealthArmor'; readonly on: boolean }
  | { readonly kind: 'UnitOrder'; readonly order: 'ecm' | 'eccm' };

export interface IGearSituation {
  /** The battle with only the units this side knows of. */
  readonly known: IGameState;
  readonly unit: IUnitGameState;
  /** The same unit and the enemies it can see, as the computer reads them. */
  readonly shooter: IAIUnitState;
  readonly enemies: readonly IAIUnitState[];
  /** What it fires this turn. */
  readonly attack: IAttackEvent | null;
}

/** Heat left when the turn ends, with the chosen shots and what is switched on. */
function heatAtTurnEnd({ attack, shooter }: IGearSituation): number {
  const { weapons = [], weaponModes } = attack?.payload ?? {};
  const fired = shooter.weapons
    .filter(({ id }) => weapons.includes(id))
    .reduce((sum, { id, heat, firingModes }) => {
      const mode = firingModes?.modes.find(
        (candidate) => candidate.id === weaponModes?.[id],
      );
      return sum + (mode?.heat ?? heat);
    }, 0);
  return (
    shooter.heat +
    computeMovementHeat(shooter.movementType, shooter.hexesMoved) +
    fired -
    (shooter.heatDissipation ?? 0)
  );
}

/**
 * A PPC that does not fire charges instead, while the heat costs nothing and an
 * enemy could be in its range after another move like the last. A held charge is
 * let go on the same terms.
 */
function capacitorOrders(situation: IGearSituation): readonly GearOrder[] {
  const { attack, enemies, shooter, unit } = situation;
  const orders: GearOrder[] = [];
  let heat = heatAtTurnEnd(situation);
  for (const { weaponId, working } of ppcCapacitorMounts(unit)) {
    const charge = unit.ppcCapacitors?.[weaponId];
    const ppc = shooter.weapons.find(({ id }) => id === weaponId);
    if (!working || !ppc || attack?.payload.weapons.includes(weaponId)) {
      continue;
    }
    const inReach = enemies.some(
      (enemy) =>
        weaponAttackDistance(shooter, enemy) <=
        ppc.longRange + shooter.hexesMoved + enemy.hexesMoved,
    );
    const held = holdsCharge(charge);
    const cool =
      heat + (held ? 0 : CAPACITOR_HEAT) < HEAT_THRESHOLDS.MOVEMENT_PENALTY;
    const on = inReach && cool;
    if (charge === undefined && on) {
      orders.push({ kind: 'SwitchEquipment', on, weaponId });
      heat += CAPACITOR_HEAT;
    } else if (charge === 'charged' && !on) {
      orders.push({ kind: 'SwitchEquipment', on, weaponId });
    }
  }
  return orders;
}

/** The damper runs while an enemy in sight has a working PPC. */
function blueShieldOrders({
  enemies,
  unit,
}: IGearSituation): readonly GearOrder[] {
  if (!unit.hasBlueShield || unit.blueShieldBurnedOut || enemies.length === 0) {
    return [];
  }
  const on = enemies.some(({ weapons }) =>
    weapons.some(({ name }) => isPpcWeapon(name)),
  );
  return on === (unit.pendingBlueShieldOn ?? unit.blueShieldOn === true)
    ? []
    : [{ kind: 'SwitchEquipment', on }];
}

/**
 * Stealth armor adds nothing at short range, so it goes off when every enemy
 * weapon that reaches is there, or when its heat could shut the unit down.
 */
function stealthOrders(situation: IGearSituation): readonly GearOrder[] {
  const { enemies, shooter, unit } = situation;
  if (!hasSwitchableStealthArmor(unit)) return [];
  const reaching = enemies.flatMap((enemy) => {
    const distance = weaponAttackDistance(enemy, shooter);
    return enemy.weapons
      .filter(({ longRange }) => distance <= longRange)
      .map(({ shortRange }) => distance > shortRange);
  });
  const heat =
    heatAtTurnEnd(situation) +
    (isStealthArmorSwitchedOn(unit) ? 0 : STEALTH_ARMOR_HEAT);
  const on =
    heat < HEAT_THRESHOLDS.SHUTDOWN_CHECK &&
    (reaching.length === 0 || reaching.includes(true));
  return on === orderedStealthArmorOn(unit)
    ? []
    : [{ kind: 'SwitchStealthArmor', on }];
}

/** What guidance adds to the cluster rolls of `weapons`, as the battle rolls. */
function guidanceBonus(
  known: IGameState,
  shooterId: string,
  targetId: string,
  weapons: readonly IWeapon[],
): number {
  return weapons.reduce((sum, weapon) => {
    const bin = findAvailableAmmoBin(
      known.units[shooterId].ammoState ?? {},
      selectedAmmoWeaponType(weapon),
      weapon.id,
    );
    if (!bin) return sum;
    return (
      sum +
      missileHitModifier(
        weaponTypeText(weapon.id, weapon.name),
        weapon,
        missileShotContext(known, shooterId, targetId, 0, 0, bin.binId),
      )
    );
  }, 0);
}

/**
 * ECCM when it restores more guidance to this unit's missiles than it gives
 * back to an enemy's; otherwise ECM. Stealth armor needs the suite on ECM.
 */
function ecmOrders({
  attack,
  enemies,
  known,
  shooter,
  unit,
}: IGearSituation): readonly GearOrder[] {
  const [suite] = intactECMSuites(unit);
  if (!suite || !attack || hasSwitchableStealthArmor(unit)) return [];
  const mode = unit.pendingECMMode ?? ecmSuiteMode(unit, suite);
  if (mode === 'off') return [];
  const { targetId, weapons } = attack.payload;
  const fired = shooter.weapons.filter(({ id }) => weapons.includes(id));
  const worth = (ecmMode: 'ecm' | 'eccm'): number => {
    const board = {
      ...known,
      units: { ...known.units, [unit.id]: { ...unit, ecmMode } },
    };
    return (
      guidanceBonus(board, unit.id, targetId, fired) -
      Math.max(
        0,
        ...enemies.map((enemy) =>
          guidanceBonus(board, enemy.unitId, unit.id, enemy.weapons),
        ),
      )
    );
  };
  const order = worth('eccm') > worth('ecm') ? 'eccm' : 'ecm';
  return order === mode ? [] : [{ kind: 'UnitOrder', order }];
}

/** The orders to give, in this order; none for a unit without such gear. */
export function chooseGearOrders(
  situation: IGearSituation,
): readonly GearOrder[] {
  return [
    ...capacitorOrders(situation),
    ...blueShieldOrders(situation),
    ...stealthOrders(situation),
    ...ecmOrders(situation),
  ];
}

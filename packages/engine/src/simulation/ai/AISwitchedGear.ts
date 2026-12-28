import type { IGameState, IUnitGameState } from '@/types/gameplay';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { HEAT_THRESHOLDS, STEALTH_ARMOR_HEAT } from '@/constants/heat';
import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import {
  shieldOrderId,
  vibrobladeOrderId,
} from '@/types/gameplay/GameSessionStatusEvents';
import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { selectedAmmoWeaponType } from '@/utils/gameplay/ammoTracking/weapons';
import { ARM_FLIP_ORDER_ID } from '@/utils/gameplay/armFlip';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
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
  VIBROBLADE_ARMS,
  workingVibroblade,
} from '@/utils/gameplay/gameState/switchedEquipmentState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import {
  missileHitModifier,
  missileShotContext,
} from '@/utils/gameplay/missileGuidance';
import { calculateMovementHeat } from '@/utils/gameplay/movement';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks';
import { lightUpOrderId } from '@/utils/gameplay/searchlights';
import { armShields } from '@/utils/gameplay/shields';
import { orderedStealthArmorOn } from '@/utils/gameplay/stealthArmorSwitch';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';
/**
 * Which of its switched gear the computer changes this turn. It weighs only its
 * own unit and the enemies its side can see, draws no dice, and proposes: the
 * orders themselves still decide what is allowed.
 */
import { entryAt } from '@/utils/indexed';

import type { IAttackEvent } from './AIPlayerEvents';
import type { IAIUnitState, IWeapon } from './types';

/** The gear a plan sets before the unit fires. */
export type IShotPlan = Pick<
  IAttackEvent['payload'],
  'ammoFeeds' | 'flipArms' | 'turnMounts'
>;

export type GearOrder =
  | {
      readonly kind: 'SwitchEquipment';
      readonly on: boolean;
      readonly weaponId?: string;
    }
  | { readonly kind: 'SwitchStealthArmor'; readonly on: boolean }
  | { readonly kind: 'UnitOrder'; readonly order: 'ecm' | 'eccm' };

interface IGearSituation {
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
  if (shooter.tracksHeat === false) return 0;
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
    calculateMovementHeat(shooter.movementType, shooter.hexesMoved) +
    (shooter.standUpHeatThisTurn ?? 0) +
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

/**
 * A vibroblade runs while an enemy stands beside the unit, its arm has not
 * fired, it cuts deeper than the same blade swung as a sword, and its heat
 * spoils no shot.
 */
function vibrobladeOrders(situation: IGearSituation): readonly GearOrder[] {
  const { attack, enemies, shooter, unit } = situation;
  const beside = enemies.some(
    (enemy) => hexDistance(shooter.position, enemy.position) === 1,
  );
  let heat = heatAtTurnEnd(situation);
  return VIBROBLADE_ARMS.flatMap((location): GearOrder[] => {
    const blade = workingVibroblade(unit, location);
    if (!blade) return [];
    const damage = (attackType: PhysicalAttackType) =>
      calculatePhysicalDamage({
        attackType,
        attackerCriticalSlots: unit.criticalSlotManifest,
        attackerTonnage: unit.tonnage ?? 0,
        componentDamage: unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
        hasTSM: unit.hasTSM,
        heat: unit.heat,
        limb: location === 'left_arm' ? 'leftArm' : 'rightArm',
        pilotingSkill: 0,
      }).targetDamage;
    const armFired = shooter.weapons.some(
      ({ id }) =>
        attack?.payload.weapons.includes(id) &&
        unit.weaponLocationById?.[id] === location,
    );
    const on =
      beside &&
      !armFired &&
      blade.damage > damage('sword') &&
      heat + blade.heat < HEAT_THRESHOLDS.TO_HIT_1;
    if (on) heat += blade.heat;
    return on === blade.active
      ? []
      : [
          {
            kind: 'SwitchEquipment',
            on,
            weaponId: vibrobladeOrderId(location),
          },
        ];
  });
}

/**
 * A shield is raised when that costs nothing: an enemy's weapon reaches, no
 * weapon the unit fires is behind the shield, and no enemy stands beside the
 * unit, so the arm gives up no punch. Otherwise it goes out of the way.
 * MegaMek's Princess never raises one.
 */
function shieldOrders(situation: IGearSituation): readonly GearOrder[] {
  const { attack, enemies, shooter, unit } = situation;
  const shields = armShields(unit);
  if (shields.length === 0) return [];
  const threatened =
    enemies.every(
      (enemy) => hexDistance(shooter.position, enemy.position) > 1,
    ) &&
    enemies.some((enemy) => {
      const distance = weaponAttackDistance(enemy, shooter);
      return enemy.weapons.some(({ longRange }) => distance <= longRange);
    });
  const fired = shooter.weapons.filter(({ id }) =>
    attack?.payload.weapons.includes(id),
  );
  return shields.flatMap(({ arm }): GearOrder[] => {
    const raised = { ...unit, shieldModes: { [arm]: 'active' as const } };
    const blocks = fired.some(({ id, location }) => {
      // By id: the reading of a raised shield is marked on `shooter` already.
      const legality = getLiveWeaponLegality({ id, location }, raised);
      return !legality.legal && legality.cause === 'shield_raised';
    });
    const mode = threatened && !blocks ? 'active' : 'none';
    return mode === (unit.shieldModes?.[arm] ?? 'none')
      ? []
      : [
          {
            kind: 'SwitchEquipment',
            on: true,
            weaponId: shieldOrderId(arm, mode),
          },
        ];
  });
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
      usableAmmo(entryAt(known.units, shooterId)) ?? {},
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
  // A squad's suite has no ECCM (MiscType.java:11016,11048,11134,11169).
  if (
    !suite ||
    !attack ||
    unit.combatState?.kind === 'squad' ||
    hasSwitchableStealthArmor(unit)
  )
    return [];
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

/** The flip, the mounts' turns and the rounds the shots were planned with. */
export function plannedShotOrders(
  plan: IShotPlan | undefined,
): readonly (GearOrder & { readonly kind: 'SwitchEquipment' })[] {
  const { ammoFeeds = [], flipArms, turnMounts = [] } = plan ?? {};
  return [
    ...(flipArms ? [{ weaponId: ARM_FLIP_ORDER_ID, on: true }] : []),
    ...turnMounts,
    ...ammoFeeds.map((weaponId) => ({ weaponId, on: true })),
  ].map((order) => ({ kind: 'SwitchEquipment', ...order }));
}

/**
 * A light on the chosen target takes darkness off the shot; the order is
 * refused when it would change nothing. Enhanced imaging needs none.
 */
function lightUpOrders({ attack, unit }: IGearSituation): readonly GearOrder[] {
  if (
    !attack ||
    unit.searchlight !== 'on' ||
    hasRepresentedActiveEI(unit.abilities ?? [], unit.neuralInterfaceActive)
  )
    return [];
  const weaponId = lightUpOrderId(attack.payload.targetId);
  return [{ kind: 'SwitchEquipment', on: true, weaponId }];
}

/** The orders to give, in this order; none for a unit without such gear. */
export function chooseGearOrders(
  situation: IGearSituation,
): readonly GearOrder[] {
  return [
    ...lightUpOrders(situation),
    ...capacitorOrders(situation),
    ...blueShieldOrders(situation),
    ...stealthOrders(situation),
    ...ecmOrders(situation),
    ...vibrobladeOrders(situation),
    ...shieldOrders(situation),
    ...plannedShotOrders(situation.attack?.payload),
  ];
}

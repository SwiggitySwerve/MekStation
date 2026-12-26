/**
 * What tasers and a ProtoMech's Electric Discharge armor do to a unit, and what
 * that costs it while it lasts: the one owner for battles, the simulator, the
 * forecast and the computer. `taserHits.ts` records it.
 */
import type {
  IUnitGameState,
  IUnitShock,
  IUnitShockedPayload,
} from '@/types/gameplay';
import type { IToHitModifierDetail } from '@/types/gameplay/CombatAttackTypes';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { plural } from '@/utils/formatting/plural';

import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
} from './criticalWeaponManifestStatus';
import { tracksHeat } from './damage/plasmaCannon';
import { isAirborneGameUnit } from './groundToGround';
import { isAirborneVTOLOrWiGEForPhysicalAttack } from './physicalAttacks/unitState';
import { weaponTypeText } from './weaponTypeText';

export type ShockSource = IUnitShockedPayload['source'];
type Shocked = Pick<IUnitGameState, 'shock'>;
type ShockTarget = Pick<IUnitGameState, 'combatState' | 'unitType'>;

/** Heavier targets shrug a 'Mech taser off (MekTaserHandler.java:80). */
const TASER_MAX_TONS = 100;
/** On an Electric Discharge roll (TWGameManager.java:13295). */
export const DISCHARGE_MODIFIER = -2;
/** What a squad's own taser roll must reach (BATaserHandler.java:166). */
export const FEEDBACK_SAFE_ON = 7;
export const FEEDBACK_TURNS = 3;
const FEEDBACK_PENALTY = 1;
/** HeatResolver.java:129. */
const INTERFERENCE_HEAT = 5;

/** Which taser a weapon is, if it is one. */
export function taserKind(
  weaponId: string,
  weaponName?: string,
): 'mech-taser' | 'battle-armor-taser' | undefined {
  const text = weaponTypeText(weaponId, weaponName);
  if (!/taser\b/i.test(text)) return undefined;
  return /battle armor|bataser/i.test(text)
    ? 'battle-armor-taser'
    : 'mech-taser';
}

/**
 * Why a taser cannot be used on this target (ComputeToHitIsImpossible.java:
 * 493-500), if so.
 */
export function taserTargetBlockedReason(
  target: IUnitGameState | undefined,
  weapon: IWeaponIdentityCandidate,
): string | undefined {
  return target &&
    (isAirborneGameUnit(target) ||
      isAirborneVTOLOrWiGEForPhysicalAttack(target, undefined)) &&
    taserKind(candidateWeaponId(weapon), weapon.name ?? weapon.weaponName)
    ? 'Tasers cannot target airborne units'
    : undefined;
}

/**
 * Why a squad's taser cannot join a volley at `targetId`: another of its tasers
 * was declared at someone else this turn (ComputeToHitIsImpossible.java:
 * 1301-1317).
 */
export function taserSplitFireReason(
  declared: readonly {
    readonly targetId: string;
    readonly weaponAttacks?: readonly IWeaponIdentityCandidate[];
  }[],
  targetId: string,
  weapon: IWeaponIdentityCandidate,
): string | undefined {
  const isSquadTaser = (mount: IWeaponIdentityCandidate) =>
    taserKind(candidateWeaponId(mount), mount.name ?? mount.weaponName) ===
    'battle-armor-taser';
  return isSquadTaser(weapon) &&
    declared.some(
      (fire) =>
        fire.targetId !== targetId && fire.weaponAttacks?.some(isSquadTaser),
    )
    ? 'The tasers of a squad fire at one target a turn'
    : undefined;
}

interface IShockRule {
  readonly shutdownOn: number;
  readonly shutdownTurns: number;
  readonly penalty: number;
  readonly penaltyTurns: number;
  readonly heat: boolean;
}

const STRONG: Readonly<Record<'mech' | 'industrial' | 'other', IShockRule>> = {
  mech: {
    shutdownOn: 11,
    shutdownTurns: 3,
    penalty: 2,
    penaltyTurns: 3,
    heat: true,
  },
  industrial: {
    shutdownOn: 8,
    shutdownTurns: 4,
    penalty: 2,
    penaltyTurns: 4,
    heat: true,
  },
  other: {
    shutdownOn: 8,
    shutdownTurns: 4,
    penalty: 2,
    penaltyTurns: 4,
    heat: false,
  },
};
const WEAK: IShockRule = {
  shutdownOn: 11,
  shutdownTurns: 3,
  penalty: 1,
  penaltyTurns: 3,
  heat: true,
};

function shockRule(source: ShockSource, target: ShockTarget): IShockRule {
  const kind = target.combatState
    ? 'other'
    : target.unitType === UnitType.INDUSTRIALMECH
      ? 'industrial'
      : 'mech';
  if (source !== 'battle-armor-taser') return STRONG[kind];
  return kind === 'mech' ? { ...WEAK, shutdownOn: 12 } : WEAK;
}

/** The result of `total`, or nothing done to the target. */
export function shockResult(
  source: ShockSource,
  target: ShockTarget,
  tonnage: number,
  total: number,
): Pick<IUnitShockedPayload, 'effect' | 'turns' | 'penalty' | 'heat'> {
  const kind = target.combatState?.kind;
  if (
    kind === 'platoon' ||
    (source === 'mech-taser' && tonnage > TASER_MAX_TONS)
  )
    return { effect: 'none' };
  // Only the small taser needs a roll against a trooper (BATaserHandler.java:86).
  if (kind === 'squad')
    return {
      effect:
        source === 'battle-armor-taser' && total < 9 ? 'none' : 'trooper-lost',
    };
  const rule = shockRule(source, target);
  return total >= rule.shutdownOn
    ? { effect: 'shutdown', turns: rule.shutdownTurns }
    : {
        effect: 'interference',
        turns: rule.penaltyTurns,
        penalty: rule.penalty,
        ...(rule.heat && { heat: true }),
      };
}

/** A new effect replaces an older one of its kind, even a longer one. */
export function applyUnitShocked(
  unit: IUnitGameState,
  { effect, source, turns = 0, penalty, heat }: IUnitShockedPayload,
): IUnitGameState {
  const { shock } = unit;
  switch (effect) {
    case 'shutdown':
      return {
        ...unit,
        shutdown: true,
        shock: {
          ...shock,
          shutdownTurns: turns,
          mayRestart: source === 'battle-armor-taser' || undefined,
        },
      };
    case 'interference':
      return {
        ...unit,
        shock: {
          ...shock,
          interferenceTurns: turns,
          penalty,
          heat: heat || undefined,
        },
      };
    case 'feedback':
      return { ...unit, shock: { ...shock, feedbackTurns: turns } };
    // The trooper's death is recorded by itself. A side that does not know the
    // unit's sheet reads of no other effect.
    case 'none':
    case 'trooper-lost':
    default:
      return unit;
  }
}

/** The shock at a turn boundary: a turn less of each (Entity.java:8236-8260). */
export function nextTurnShock({ shock }: Shocked): Shocked {
  if (!shock) return {};
  const less = (turns: number | undefined) => Math.max(0, (turns ?? 0) - 1);
  const shutdownTurns = less(shock.shutdownTurns);
  const interferenceTurns = less(shock.interferenceTurns);
  const feedbackTurns = less(shock.feedbackTurns);
  if (shutdownTurns + interferenceTurns + feedbackTurns === 0)
    return { shock: undefined };
  return {
    shock: {
      ...(shutdownTurns > 0 && {
        shutdownTurns,
        ...(shock.mayRestart && { mayRestart: true }),
      }),
      ...(interferenceTurns > 0 && {
        interferenceTurns,
        penalty: shock.penalty,
        ...(shock.heat && { heat: true }),
      }),
      ...(feedbackTurns > 0 && { feedbackTurns }),
    },
  };
}

/** Whether a shock still keeps the unit's reactor from starting. */
export function heldDownByShock({ shock }: Shocked): boolean {
  return (shock?.shutdownTurns ?? 0) > 0;
}

/**
 * What a unit that a battle armor taser shut down rolls to start up early, each
 * Heat Phase (HeatResolver.java:309-317, 665-674).
 */
export function earlyRestartNumber(
  unit: Pick<IUnitGameState, 'shock' | 'combatState'>,
): number | undefined {
  if (!heldDownByShock(unit) || !unit.shock?.mayRestart) return undefined;
  return unit.combatState ? 8 : 7;
}

/** The shock without what kept the reactor down. */
export function withoutShutdown(
  shock: IUnitShock | undefined,
): IUnitShock | undefined {
  if (!shock) return undefined;
  const { shutdownTurns: _turns, mayRestart: _early, ...rest } = shock;
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/** What interference adds to the unit's piloting rolls (Entity.java:8962). */
export function shockPilotingModifier({ shock }: Shocked): number {
  return (shock?.interferenceTurns ?? 0) > 0 ? (shock?.penalty ?? 0) : 0;
}

/** ComputeAttackerToHitMods.java:223-225, 243-245. */
export function shockToHitModifiers(
  unit: Shocked,
): readonly IToHitModifierDetail[] {
  const lines = [
    ['Taser Interference', shockPilotingModifier(unit)],
    [
      'Taser Feedback',
      (unit.shock?.feedbackTurns ?? 0) > 0 ? FEEDBACK_PENALTY : 0,
    ],
  ] as const;
  return lines.flatMap(([name, value]) =>
    value === 0
      ? []
      : [{ name, value, source: 'other', description: `${name}: +${value}` }],
  );
}

/** The heat of each Heat Phase under interference. */
export function shockInterferenceHeat(unit: IUnitGameState): number {
  const { shock } = unit;
  return shock?.heat && (shock.interferenceTurns ?? 0) > 0 && tracksHeat(unit)
    ? INTERFERENCE_HEAT
    : 0;
}

export interface IShockStatus {
  readonly kind: 'shutdown' | 'interference' | 'feedback';
  /** Turns left, this one included. */
  readonly turns: number;
  readonly text: string;
}

/** What still works on the unit, for its card. */
export function shockStatus({ shock }: Shocked): readonly IShockStatus[] {
  if (!shock) return [];
  const { shutdownTurns = 0, interferenceTurns = 0, feedbackTurns = 0 } = shock;
  const status = (
    kind: IShockStatus['kind'],
    turns: number,
    what: string,
  ): readonly IShockStatus[] =>
    turns > 0
      ? [{ kind, turns, text: `${what}, ${plural(turns, 'turn')} left` }]
      : [];
  return [
    ...status('shutdown', shutdownTurns, 'Shut down by a taser'),
    ...status(
      'interference',
      interferenceTurns,
      `Systems disrupted: +${shock.penalty} to hit and on piloting rolls` +
        (shock.heat ? `, +${INTERFERENCE_HEAT} heat a turn` : ''),
    ),
    ...status(
      'feedback',
      feedbackTurns,
      `Taser feedback: +${FEEDBACK_PENALTY} to hit`,
    ),
  ];
}

/**
 * What the computer counts a taser hit for beside its damage, in points of
 * damage. MekStation's own judgment; MegaMek's computer counts the damage alone.
 */
const WORTH = {
  shutdown: 25,
  interference: 6,
  'trooper-lost': 10,
  none: 0,
  feedback: 0,
} as const satisfies Record<IUnitShockedPayload['effect'], number>;

/** The average of that worth over the shock roll; a unit already down adds none. */
export function shockWorth(
  weapon: { readonly id: string; readonly name: string },
  target: ShockTarget & Shocked & { readonly tonnage?: number },
): number {
  const source = taserKind(weapon.id, weapon.name);
  if (!source || heldDownByShock(target)) return 0;
  let worth = 0;
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++)
      worth +=
        WORTH[shockResult(source, target, target.tonnage ?? 0, a + b).effect];
  return worth / 36;
}

/** Whether the unit strikes with charged Electric Discharge armor. */
export function strikesWithDischarge(
  unit: Pick<IUnitGameState, 'combatState'>,
): boolean {
  return (
    unit.combatState?.kind === 'proto' &&
    unit.combatState.state.dischargeArmor === true
  );
}

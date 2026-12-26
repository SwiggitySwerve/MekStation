/**
 * The optional rule "Ghost Targets", off by default: MegaMek's
 * `tacops_ghost_target` in its standard mode (TO:AR pp.100-102). Before anyone
 * fires, a unit may send false sensor echoes at one unit within 6 hexes: they
 * protect a friend or jam an enemy. This file owns who can, and what a shot
 * pays; the orders and the rolls are `ghostTargetOrders.ts`. MegaMek
 * 48fcb2f64: Entity.java:6747-6765, Mek.java:5920-5931,
 * ComputeTargetToHitMods.java:170-203. Not built: the older area mode.
 */
import type {
  IGameState,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';

import { LockState } from '@/types/gameplay';
import { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';

import type { ECMMode } from './types';

import { infantryKind } from '../infantry/identity';
import {
  ecmSuiteMode,
  electronicWarfareFromUnits,
  intactECMSuites,
  isStealthArmorActive,
} from './fromUnits';
import { GHOST_TARGETS } from './ghostTargetsId';
import { probeRange } from './probe';
import { isLineUnderAngelECM, isLineUnderECM } from './status';

/** What the opening adds to the battle's first state when the rule is on. */
export function seedGhostTargetsRule(
  optionalRules: readonly string[] | undefined,
): Pick<IGameState, 'ghostTargets'> {
  return optionalRules?.includes(GHOST_TARGETS) ? { ghostTargets: true } : {};
}

/** The equipment that makes them; each makes one a turn. */
export type GhostTargetGear = 'ecm' | 'console' | 'comms';

/** Gear with a switch of its own; an ECM suite has its mode for it. */
export type GhostTargetSwitch = Exclude<GhostTargetGear, 'ecm'>;

/** Entity.java:6758-6761. */
const COMMUNICATIONS_TONS = 7;

/** Entity.java:15036-15047. */
export const GHOST_TARGET_CAP = 3;

const GHOST_MODES: ReadonlySet<ECMMode> = new Set([
  'ghost',
  'ecm-ghost',
  'eccm-ghost',
]);

export function isGhostTargetMode(mode: ECMMode): boolean {
  return GHOST_MODES.has(mode);
}

/** A 'Mech's command console needs no mode of its own (Mek.java:5920-5931). */
function hasMekCommandConsole(unit: IUnitGameState): boolean {
  return (
    unit.combatState === undefined &&
    /command\s*console$/i.test(unit.initiativeEquipment?.cockpitType ?? '')
  );
}

/**
 * The gear the unit can switch over to ghost targets: 7 tons of
 * communications equipment, which then help no initiative, and a vehicle's
 * command console (Entity.java:14765-14790).
 */
export function ghostTargetSwitches(
  unit: IUnitGameState,
): readonly GhostTargetSwitch[] {
  const profile = unit.initiativeEquipment;
  return [
    ...((profile?.workingCommunicationsTonnage ?? 0) >= COMMUNICATIONS_TONS
      ? (['comms'] as const)
      : []),
    ...(unit.combatState?.kind === 'vehicle' &&
    profile?.commandConsoleProducerEquipmentIds?.some((id) => /tank/i.test(id))
      ? (['console'] as const)
      : []),
  ];
}

/** What the unit has set to make ghost targets, working or not used yet. */
function ghostTargetGear(unit: IUnitGameState): readonly GhostTargetGear[] {
  return [
    ...(intactECMSuites(unit).some((suite) =>
      isGhostTargetMode(ecmSuiteMode(unit, suite)),
    )
      ? (['ecm'] as const)
      : []),
    ...(hasMekCommandConsole(unit) ? (['console'] as const) : []),
    ...ghostTargetSwitches(unit).filter(
      (gear) => unit.ghostTargetSwitches?.[gear] === true,
    ),
  ];
}

/**
 * The equipment the unit has yet to name a target for this turn. Nobody fires
 * while any unit has some left (`gameSessionActivation.ts`), as MegaMek does
 * this in a phase before the firing phase (TWPhaseEndManager.java:179-186).
 */
export function openGhostTargetGear(
  { ghostTargets, sequencedTurns, phase }: IGameState,
  unit: IUnitGameState | undefined,
): readonly GhostTargetGear[] {
  if (
    !ghostTargets ||
    !sequencedTurns ||
    !unit ||
    phase !== GamePhase.WeaponAttack ||
    (unit.lockState !== LockState.Pending &&
      unit.lockState !== LockState.Planning)
  )
    return [];
  return ghostTargetGear(unit).filter(
    (gear) => unit.ghostTargetOrders?.[gear] === undefined,
  );
}

/** Whether the unit still has a ghost target to name, or to do without. */
export function choosesGhostTarget(
  { currentState }: { readonly currentState: IGameState },
  unitId: string | null | undefined,
): boolean {
  return (
    !!unitId &&
    openGhostTargetGear(currentState, currentState.units[unitId]).length > 0
  );
}

/** Enemy ECM over the unit's own hex, or an ECM pod on it (ComputeECM.java:544). */
export function isJammedInPlace(
  { units, ecmLineEndsOnly }: IGameState,
  { position, side, iNarcPods }: IUnitGameState,
  covers: typeof isLineUnderECM = isLineUnderECM,
): boolean {
  return (
    iNarcPods?.some(({ podType }) => podType === 'ecm') === true ||
    covers(
      position,
      side,
      position,
      electronicWarfareFromUnits(units),
      ecmLineEndsOnly,
    )
  );
}

/**
 * Whether the unit has an active probe that works where it stands. Any enemy
 * ECM there stops it, but only an Angel suite stops a Beagle probe or, with
 * the Core house rule, a Bloodhound instead (Entity.java:6853-6900,
 * TWRulesEquipment.java:225-236, CoreRulesEquipment.java:182-193).
 */
export function hasWorkingProbe(
  state: IGameState,
  unit: IUnitGameState,
): boolean {
  if (state.electromagneticInterference || probeRange(unit) === 0) return false;
  const [mount] = unit.activeProbes ?? [];
  const resists = state.coreProbeEcm
    ? mount?.type === 'bloodhound'
    : /beagle/i.test(mount?.sourceEquipmentId ?? '');
  return !isJammedInPlace(
    state,
    unit,
    resists ? isLineUnderAngelECM : isLineUnderECM,
  );
}

/**
 * A working active probe sees through ghost targets, unless the unit's own
 * stealth armor is on.
 */
export function seesThroughGhostTargets(
  state: IGameState,
  unit: IUnitGameState,
): boolean {
  return !isStealthArmorActive(unit) && hasWorkingProbe(state, unit);
}

export function isPlatoon(unit: IUnitGameState): boolean {
  return (
    infantryKind({
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    }) === 'platoon'
  );
}

/** The ghost targets that count between two units. */
export interface IGhostTargetEffect {
  readonly cover: number;
  readonly jamming: number;
}

export function ghostTargetEffect(
  state: IGameState,
  attacker: IUnitGameState,
  target: IUnitGameState,
): IGhostTargetEffect | undefined {
  const cover = target.ghostTargetCover ?? 0;
  const jamming = attacker.ghostTargetJamming ?? 0;
  return cover + jamming === 0 ||
    isPlatoon(attacker) ||
    seesThroughGhostTargets(state, attacker)
    ? undefined
    : { cover, jamming };
}

/**
 * What ghost targets add to one weapon attack: the one owner for the preview,
 * the declaration and the computer. TAG picks its target before ghost targets
 * are made, so neither a TAG shot nor semi-guided missiles at a tagged unit
 * meet the ones that protect it.
 */
export function ghostTargetModifiers(
  effect: IGhostTargetEffect | undefined,
  shot: { readonly isTag: boolean; readonly followsTag: boolean },
): readonly IToHitModifierDetail[] {
  if (!effect || shot.isTag) return [];
  const detail = (name: string, value: number): IToHitModifierDetail[] =>
    value > 0
      ? [
          {
            name,
            value,
            source: 'equipment',
            description: `${name}: +${value}`,
          },
        ]
      : [];
  return [
    ...detail(
      'Ghost Targets (Target Protected)',
      shot.followsTag ? 0 : effect.cover,
    ),
    ...detail('Ghost Targets (Shooter Jammed)', effect.jamming),
  ];
}
